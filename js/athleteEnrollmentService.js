// GEM-SDL-UX-004B-01: Additional Club Enrollment, Separate Transfers, and Split Club/Team Profile Approval RPCs.
// All authorization is server-enforced; UI never merges additional enrollment with transfer semantics.
import { supabaseClient, ATHLETE_V1_ENABLED } from './config.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const JERSEY_RE = /^[0-9]{1,2}$/;

const cancelled = () => new DOMException('Account or scope changed.', 'AbortError');
const inputError = message => Object.assign(new Error(message), { status: 400, code: '22023' });

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function checkReason(value) {
  const reason = cleanText(value);
  if (reason.length < 1 || reason.length > 500) {
    throw inputError('Enter a reason of 1 to 500 characters.');
  }
  return reason;
}

function normalizeEnrollmentError(name, error) {
  const code = String(error?.code || '').toUpperCase();
  const isJerseyConflict = (name === 'sdl_v5_approve_additional_club' || name === 'sdl_v5_approve_transfer') &&
    (code === '23505' || /jersey/i.test(String(error?.message || '')));
  const status = isJerseyConflict ? 409 : ({
    '42501': 403,
    PT403: 403,
    PGRST301: 401,
    PT401: 401,
    PT409: 409,
    '23505': 409,
    '22023': 400,
    PT400: 400,
    PGRST202: 404
  })[code] || (Number.isInteger(error?.status) && error.status >= 400 ? error.status : 503);

  let message;
  if (isJerseyConflict) {
    message = 'Jersey number conflicts on the destination team (leading zeros such as 07 and 7 match). Choose another jersey and retry.';
  } else if (status === 401) {
    message = 'Your session expired. Sign in again to continue.';
  } else if (status === 403) {
    message = 'Your account does not have permission for this club or team action.';
  } else if (status === 409) {
    if (name === 'sdl_v5_request_additional_club') {
      message = 'An active enrollment request or club enrollment already exists for this destination. Refresh and review existing requests.';
    } else if (name === 'sdl_v5_review_additional_club' || name === 'sdl_v5_approve_additional_club') {
      message = 'This enrollment request is expired, revoked, already used, or conflicts with an active enrollment or jersey.';
    } else if (name === 'sdl_v5_review_club_profile' || name === 'sdl_v5_review_team_profile' || name === 'sdl_v5_edit_profile') {
      message = 'The profile changed before your update was saved. Reload the latest snapshot before trying again.';
    } else {
      message = 'This request changed or conflicted with current records. Refresh before retrying.';
    }
  } else if (status === 400) {
    message = 'Check the entered identifiers, jersey number, and reason, then try again.';
  } else if (status === 404) {
    message = 'This workflow is not active in this environment yet.';
  } else {
    message = 'The request could not be confirmed. Refresh before retrying.';
  }
  return Object.assign(new Error(message), { status, code });
}

export function validateBaseballProfileResponse(data) {
  if (!data || typeof data !== 'object') {
    throw Object.assign(new Error('Unexpected baseball profile response.'), { status: 502 });
  }
  const clubProfile = data.club_profile && typeof data.club_profile === 'object'
    ? {
      preferred_name: typeof data.club_profile.preferred_name === 'string' ? data.club_profile.preferred_name : '',
      throws: typeof data.club_profile.throws === 'string' ? data.club_profile.throws : null,
      bats: typeof data.club_profile.bats === 'string' ? data.club_profile.bats : null
    }
    : null;
  const teamProfile = data.team_profile && typeof data.team_profile === 'object'
    ? {
      assignment_id: isUuid(data.team_profile.assignment_id) ? data.team_profile.assignment_id : null,
      jersey: data.team_profile.jersey === null || data.team_profile.jersey === undefined ? null : String(data.team_profile.jersey),
      position: typeof data.team_profile.position === 'string' ? data.team_profile.position : null
    }
    : null;

  return {
    player_id: isUuid(data.player_id) ? data.player_id : null,
    team_id: isUuid(data.team_id) ? data.team_id : null,
    preferred_name: typeof data.preferred_name === 'string' ? data.preferred_name : '',
    bats: typeof data.bats === 'string' ? data.bats : null,
    throws: typeof data.throws === 'string' ? data.throws : null,
    jersey: data.jersey === null || data.jersey === undefined ? null : String(data.jersey),
    position: typeof data.position === 'string' ? data.position : null,
    club_profile: clubProfile,
    club_approved: data.club_approved === true,
    team_profile: teamProfile,
    team_approved: data.team_approved === null || data.team_approved === undefined ? null : data.team_approved === true,
    approved: data.approved === true,
    team_selection_required: data.team_selection_required === true,
    jersey_requires_team_review: data.jersey_requires_team_review === true
  };
}

export function createAthleteEnrollmentService({ auth, client = supabaseClient, athleteV1Enabled = ATHLETE_V1_ENABLED } = {}) {
  const isV1Enabled = () => Boolean(typeof athleteV1Enabled === 'function' ? athleteV1Enabled() : athleteV1Enabled);
  async function rpc(name, args, signal) {
    if (!isV1Enabled()) {
      throw Object.assign(new Error('Athlete V1 enrollment and profile approval workflows are not enabled in this environment.'), { status: 503, code: 'ATHLETE_V1_DISABLED' });
    }
    const identity = auth?.captureIdentity?.();
    if (signal?.aborted || (identity && !auth.isCurrentIdentity(identity))) throw cancelled();
    let request = client.rpc(name, args);
    if (signal && typeof request?.abortSignal === 'function') request = request.abortSignal(signal);
    const { data, error } = await request;
    if (signal?.aborted || (identity && !auth.isCurrentIdentity(identity))) throw cancelled();
    if (error) throw normalizeEnrollmentError(name, error);
    return data;
  }

  return {
    // ---- Additional Club Enrollment (preserves source club, assignments, and consent) ----
    async requestAdditionalClub({ sourcePlayerId, sourceTeamId, destinationTeamId, preferredName, signal } = {}) {
      if (!isUuid(sourcePlayerId) || !isUuid(sourceTeamId) || !isUuid(destinationTeamId)) {
        throw inputError('Select a valid source player, source team, and destination team UUID.');
      }
      const name = cleanText(preferredName);
      if (name.length < 1 || name.length > 120) {
        throw inputError('Enter a preferred display name (1 to 120 characters).');
      }
      const requestId = await rpc('sdl_v5_request_additional_club', {
        p_source_player: sourcePlayerId,
        p_source_team: sourceTeamId,
        p_destination_team: destinationTeamId,
        p_name: name
      }, signal);
      if (!isUuid(requestId)) {
        throw Object.assign(new Error('Unexpected additional-enrollment request receipt.'), { status: 502 });
      }
      return requestId;
    },

    async reviewAdditionalClub({ requestId, signal } = {}) {
      const id = cleanText(requestId);
      if (!isUuid(id)) throw inputError('Enter a valid enrollment request UUID.');
      const data = await rpc('sdl_v5_review_additional_club', { p_request: id }, signal);
      if (!data || !isUuid(data.team_id) || typeof data.preferred_name !== 'string') {
        throw Object.assign(new Error('Unexpected enrollment review response.'), { status: 502 });
      }
      return {
        request_id: id,
        team_id: data.team_id,
        preferred_name: data.preferred_name,
        expires_at: typeof data.expires_at === 'string' ? data.expires_at : null
      };
    },

    async approveAdditionalClub({ requestId, jersey, reason, signal } = {}) {
      const id = cleanText(requestId);
      if (!isUuid(id)) throw inputError('Enter a valid enrollment request UUID.');
      const number = cleanText(jersey);
      if (!JERSEY_RE.test(number)) throw inputError('Enter a one- or two-digit jersey number (e.g. 07 or 19).');
      const playerId = await rpc('sdl_v5_approve_additional_club', {
        p_request: id,
        p_jersey: number,
        p_reason: checkReason(reason)
      }, signal);
      if (!isUuid(playerId)) {
        throw Object.assign(new Error('Unexpected enrollment approval response.'), { status: 502 });
      }
      return playerId;
    },

    async revokeAdditionalClub({ requestId, signal } = {}) {
      const id = cleanText(requestId);
      if (!isUuid(id)) throw inputError('Enter a valid enrollment request UUID.');
      await rpc('sdl_v5_revoke_additional_club', { p_request: id }, signal);
      return true;
    },

    // ---- Separate Transfer Workflow (distinct from additional club enrollment) ----
    async requestTransfer({ playerId, fromTeamId, toTeamId, reason, signal } = {}) {
      if (!isUuid(playerId) || !isUuid(fromTeamId) || !isUuid(toTeamId)) {
        throw inputError('Valid player, source team, and destination team UUIDs are required for a transfer.');
      }
      if (fromTeamId === toTeamId) throw inputError('Destination team must differ from the source team.');
      const requestId = await rpc('sdl_v5_request_transfer', {
        p_player: playerId,
        p_from: fromTeamId,
        p_to: toTeamId,
        p_reason: checkReason(reason)
      }, signal);
      if (!isUuid(requestId)) {
        throw Object.assign(new Error('Unexpected transfer request receipt.'), { status: 502 });
      }
      return requestId;
    },

    async approveTransfer({ requestId, asRole, jersey, reason, signal } = {}) {
      const id = cleanText(requestId);
      if (!isUuid(id)) throw inputError('Enter a valid transfer request UUID.');
      if (!['guardian', 'destination'].includes(asRole)) {
        throw inputError('Transfer approval actor must be guardian or destination.');
      }
      const number = jersey === null || jersey === undefined || cleanText(jersey) === '' ? null : cleanText(jersey);
      if (number !== null && !JERSEY_RE.test(number)) {
        throw inputError('Enter a one- or two-digit jersey number.');
      }
      const completed = await rpc('sdl_v5_approve_transfer', {
        p_request: id,
        p_as: asRole,
        p_jersey: number,
        p_reason: checkReason(reason)
      }, signal);
      return Boolean(completed);
    },

    // ---- Independent Club & Team Baseball Profile Read + Approval ----
    async fetchBaseballProfile({ playerId, teamId = null, signal } = {}) {
      if (!isUuid(playerId)) throw inputError('Valid club player UUID required.');
      if (teamId !== null && teamId !== '' && !isUuid(teamId)) throw inputError('Valid team UUID required.');
      const data = teamId
        ? await rpc('sdl_004_pilot_team_baseball_profile', { p_player: playerId, p_team: teamId }, signal)
        : await rpc('sdl_004_pilot_baseball_profile', { p_player: playerId }, signal);
      return validateBaseballProfileResponse(data);
    },

    async reviewClubProfile({ playerId, approved, expectedClubProfile = null, signal } = {}) {
      if (!isUuid(playerId) || typeof approved !== 'boolean') {
        throw inputError('Valid player UUID and approval decision required.');
      }
      if (approved && (!expectedClubProfile || typeof expectedClubProfile !== 'object')) {
        throw inputError('Club profile snapshot required before approving.');
      }
      await rpc('sdl_v5_review_club_profile', {
        p_player: playerId,
        p_approved: approved,
        p_expected: approved ? expectedClubProfile : null
      }, signal);
      return true;
    },

    async reviewTeamProfile({ playerId, teamId, approved, expectedTeamProfile = null, signal } = {}) {
      if (!isUuid(playerId) || !isUuid(teamId) || typeof approved !== 'boolean') {
        throw inputError('Valid player UUID, team UUID, and approval decision required.');
      }
      if (approved && (!expectedTeamProfile || typeof expectedTeamProfile !== 'object')) {
        throw inputError('Team profile snapshot required before approving.');
      }
      await rpc('sdl_v5_review_team_profile', {
        p_player: playerId,
        p_team: teamId,
        p_approved: approved,
        p_expected: approved ? expectedTeamProfile : null
      }, signal);
      return true;
    },

    async editClubProfile({ playerId, fields, expectedFields, reason, caseId = null, signal } = {}) {
      if (!isUuid(playerId) || !fields || typeof fields !== 'object' || !expectedFields || typeof expectedFields !== 'object') {
        throw inputError('Valid player UUID, fields, and expected prior values are required.');
      }
      if (caseId !== null && !isUuid(caseId)) throw inputError('Invalid case UUID.');
      await rpc('sdl_v5_edit_profile', {
        p_player: playerId,
        p_fields: fields,
        p_expected: expectedFields,
        p_reason: checkReason(reason),
        p_case: caseId
      }, signal);
      return true;
    }
  };
}
