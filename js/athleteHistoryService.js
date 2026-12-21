// GEM-SDL-UX-004B-01: Guardian permanent athlete identity & consolidated history v1 RPC adapter.
// Preserves null provenance, unknown dates, unknown teams, and exact cursor pagination.
import { supabaseClient, ATHLETE_V1_ENABLED } from './config.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export const HISTORY_KINDS = Object.freeze([
  'enrollment',
  'membership',
  'official',
  'parent',
  'growth',
  'measurement',
  'video'
]);

const HISTORY_KIND_SET = new Set(HISTORY_KINDS);
const OFFICIAL_STATUSES = new Set(['official', 'historical', 'invalidated', 'superseded']);

const cancelled = () => new DOMException('Account or scope changed.', 'AbortError');
const invalidResponse = (msg = 'Unexpected athlete history response.') =>
  Object.assign(new Error(msg), { status: 502, code: 'ATHLETE_HISTORY_INVALID' });

function isUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

function nullableUuid(value, label) {
  if (value === null || value === undefined || value === '') return null;
  if (!isUuid(value)) throw invalidResponse(`Invalid ${label} identifier.`);
  return value;
}

function nullableString(value) {
  if (value === null || value === undefined) return null;
  return typeof value === 'string' ? value : String(value);
}

function nullableDate(value, label) {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !DATE_RE.test(value)) {
    throw invalidResponse(`Invalid ${label} date.`);
  }
  return value;
}

export function normalizeAthleteRpcError(error, fallback = 'Athlete history is currently unavailable.') {
  const code = String(error?.code || '').toUpperCase();
  const status = ({
    '42501': 403,
    PT403: 403,
    PGRST301: 401,
    PT401: 401,
    '22023': 400,
    PT400: 400,
    PT409: 409,
    '23505': 409,
    PGRST202: 404
  })[code] || (Number.isInteger(error?.status) && error.status >= 400 ? error.status : 503);

  const message = ({
    401: 'Your session expired. Sign in again to view family athlete records.',
    403: 'Access to this athlete record is no longer permitted. Refresh your account permissions.',
    400: 'Invalid filter or pagination cursor. Reset filters and try again.',
    409: 'This record changed in another session. Refresh and try again.',
    404: 'Athlete history service is not yet active in this environment.'
  })[status] || fallback;

  return Object.assign(new Error(message), { status, code });
}

export function validateGuardianAthletesResponse(data) {
  if (!data || typeof data !== 'object' || data.version !== 1 || !Array.isArray(data.items)) {
    throw invalidResponse('Unsupported guardian athletes response.');
  }
  if (data.next_after !== null && data.next_after !== undefined && !isUuid(data.next_after)) {
    throw invalidResponse('Invalid guardian athletes pagination cursor.');
  }
  const seen = new Set();
  const items = data.items.map(row => {
    if (!row || typeof row !== 'object' || !isUuid(row.athlete_id) || seen.has(row.athlete_id)) {
      throw invalidResponse('Malformed or duplicate guardian athlete entry.');
    }
    seen.add(row.athlete_id);
    return {
      athlete_id: row.athlete_id,
      preferred_name: typeof row.preferred_name === 'string' && row.preferred_name.trim()
        ? row.preferred_name.trim()
        : null
    };
  });
  return {
    version: 1,
    items,
    next_after: data.next_after ?? null
  };
}

function validateItemData(kind, raw) {
  const data = raw && typeof raw === 'object' ? raw : {};
  if (kind === 'enrollment') {
    return {
      status: nullableString(data.status) || 'unknown',
      started_at: nullableString(data.started_at),
      ended_at: nullableString(data.ended_at)
    };
  }
  if (kind === 'membership') {
    return {
      status: nullableString(data.status) || 'unknown',
      start_date: nullableString(data.start_date),
      end_date: nullableString(data.end_date),
      // Preserve jersey text verbatim including leading zeros (e.g. "07")
      jersey: data.jersey === null || data.jersey === undefined ? null : String(data.jersey),
      position: nullableString(data.position)
    };
  }
  if (kind === 'official') {
    const status = OFFICIAL_STATUSES.has(data.status) ? data.status : 'historical';
    return {
      metric: nullableString(data.metric),
      value: data.value === null || data.value === undefined ? null : Number(data.value),
      protocol_id: nullableString(data.protocol_id),
      unit: nullableString(data.unit),
      session_id: nullableUuid(data.session_id, 'session_id'),
      submission_id: nullableUuid(data.submission_id, 'submission_id'),
      enrollment_id: nullableUuid(data.enrollment_id, 'enrollment_id'),
      approved_at: nullableString(data.approved_at),
      invalidated_at: nullableString(data.invalidated_at),
      status,
      evidence_video_id: nullableUuid(data.evidence_video_id, 'evidence_video_id'),
      evidence_private_playback: data.evidence_private_playback === true,
      evidence_shared_team_id: nullableUuid(data.evidence_shared_team_id, 'evidence_shared_team_id')
    };
  }
  if (kind === 'parent') {
    return {
      status: nullableString(data.status) || 'pending',
      protocol_id: nullableString(data.protocol_id),
      metric: nullableString(data.metric),
      unit: nullableString(data.unit),
      value: data.value === null || data.value === undefined ? null : Number(data.value),
      submitted_at: nullableString(data.submitted_at),
      submitted_by_you: data.submitted_by_you === true,
      reviewed_at: nullableString(data.reviewed_at),
      revision: Number.isSafeInteger(data.revision) ? data.revision : null,
      session_id: nullableUuid(data.session_id, 'session_id'),
      enrollment_id: nullableUuid(data.enrollment_id, 'enrollment_id'),
      supersedes: nullableUuid(data.supersedes, 'supersedes'),
      superseded_by: nullableUuid(data.superseded_by, 'superseded_by'),
      evidence_video_id: nullableUuid(data.evidence_video_id, 'evidence_video_id'),
      evidence_private_playback: data.evidence_private_playback === true,
      evidence_shared_team_id: nullableUuid(data.evidence_shared_team_id, 'evidence_shared_team_id')
    };
  }
  if (kind === 'growth') {
    return {
      height_cm: data.height_cm === null || data.height_cm === undefined ? null : Number(data.height_cm),
      weight_kg: data.weight_kg === null || data.weight_kg === undefined ? null : Number(data.weight_kg),
      revision: Number.isSafeInteger(data.revision) ? data.revision : null,
      recorded_role: nullableString(data.recorded_role)
    };
  }
  if (kind === 'measurement') {
    const metrics = data.metrics && typeof data.metrics === 'object' && !Array.isArray(data.metrics)
      ? Object.fromEntries(
        Object.entries(data.metrics)
          .filter(([k, v]) => typeof k === 'string' && v !== null && v !== undefined)
          .map(([k, v]) => [k, Number.isFinite(Number(v)) ? Number(v) : String(v)])
      )
      : {};
    return {
      metrics,
      status: nullableString(data.status) || 'unattested'
    };
  }
  // kind === 'video'
  return {
    category: nullableString(data.category) || 'training',
    status: nullableString(data.status) || 'unknown',
    source_kind: nullableString(data.source_kind),
    enrollment_id: nullableUuid(data.enrollment_id, 'enrollment_id'),
    date_source: nullableString(data.date_source) || 'submitted_at',
    // Never invent a recording_date; preserve null verbatim
    recording_date: nullableString(data.recording_date),
    private_playback: data.private_playback === true,
    shared_team_id: nullableUuid(data.shared_team_id, 'shared_team_id')
  };
}

export function validateAthleteHistoryResponse(data, expectedAthleteId = null) {
  if (!data || typeof data !== 'object' || data.version !== 1 || !isUuid(data.athlete_id) || !Array.isArray(data.items)) {
    throw invalidResponse('Unsupported athlete history response.');
  }
  if (expectedAthleteId && data.athlete_id !== expectedAthleteId) {
    throw invalidResponse('Athlete history response did not match the selected athlete.');
  }
  if (data.next_cursor !== null && data.next_cursor !== undefined && typeof data.next_cursor !== 'object') {
    throw invalidResponse('Invalid athlete history cursor.');
  }
  const seenKeys = new Set();
  const items = data.items.map(row => {
    if (!row || typeof row !== 'object' || !HISTORY_KIND_SET.has(row.kind) || !isUuid(row.id)) {
      throw invalidResponse('Malformed athlete history item.');
    }
    const key = `${row.kind}:${row.id}`;
    if (seenKeys.has(key)) throw invalidResponse('Duplicate item in athlete history page.');
    seenKeys.add(key);
    return {
      key,
      kind: row.kind,
      id: row.id,
      date: nullableDate(row.date, 'date'),
      occurred_at: nullableString(row.occurred_at),
      player_id: nullableUuid(row.player_id, 'player_id'),
      organization_id: nullableUuid(row.organization_id, 'organization_id'),
      club_name: nullableString(row.club_name),
      team_id: nullableUuid(row.team_id, 'team_id'),
      team_name: nullableString(row.team_name),
      season_id: nullableUuid(row.season_id, 'season_id'),
      data: validateItemData(row.kind, row.data)
    };
  });
  return {
    version: 1,
    athlete_id: data.athlete_id,
    items,
    // Keep next_cursor opaque and unchanged for paging
    next_cursor: data.next_cursor ?? null
  };
}

export function createAthleteHistoryService({ auth, client = supabaseClient, athleteV1Enabled = ATHLETE_V1_ENABLED } = {}) {
  const isV1Enabled = () => Boolean(typeof athleteV1Enabled === 'function' ? athleteV1Enabled() : athleteV1Enabled);
  async function rpc(name, args, signal) {
    if (!isV1Enabled()) {
      throw Object.assign(new Error('Consolidated athlete history is not enabled in this environment.'), { status: 503, code: 'ATHLETE_V1_DISABLED' });
    }
    const identity = auth?.captureIdentity?.();
    if (signal?.aborted || (identity && !auth.isCurrentIdentity(identity))) throw cancelled();
    let request = client.rpc(name, args);
    if (signal && typeof request?.abortSignal === 'function') request = request.abortSignal(signal);
    const { data, error } = await request;
    if (signal?.aborted || (identity && !auth.isCurrentIdentity(identity))) throw cancelled();
    if (error) throw normalizeAthleteRpcError(error);
    return data;
  }

  return {
    async listGuardianAthletes({ after = null, limit = 20, signal } = {}) {
      if (after !== null && !isUuid(after)) {
        throw Object.assign(new Error('Invalid athlete pagination cursor.'), { status: 400, code: '22023' });
      }
      const safeLimit = Number.isInteger(limit) && limit >= 1 && limit <= 50 ? limit : 20;
      const data = await rpc('sdl_v5_guardian_athletes', { p_after: after, p_limit: safeLimit }, signal);
      return validateGuardianAthletesResponse(data);
    },

    async fetchAthleteHistory({
      athleteId,
      clubId = null,
      teamId = null,
      from = null,
      to = null,
      types = null,
      cursor = null,
      limit = 30,
      signal
    } = {}) {
      if (!isUuid(athleteId)) {
        throw Object.assign(new Error('Select a verified athlete first.'), { status: 400, code: '22023' });
      }
      if (clubId !== null && clubId !== '' && !isUuid(clubId)) {
        throw Object.assign(new Error('Invalid club filter.'), { status: 400, code: '22023' });
      }
      if (teamId !== null && teamId !== '' && !isUuid(teamId)) {
        throw Object.assign(new Error('Invalid team filter.'), { status: 400, code: '22023' });
      }
      if (from !== null && from !== '' && !DATE_RE.test(from)) {
        throw Object.assign(new Error('Invalid start date filter.'), { status: 400, code: '22023' });
      }
      if (to !== null && to !== '' && !DATE_RE.test(to)) {
        throw Object.assign(new Error('Invalid end date filter.'), { status: 400, code: '22023' });
      }
      if (from && to && from > to) {
        throw Object.assign(new Error('Start date must be on or before end date.'), { status: 400, code: '22023' });
      }
      let safeTypes = null;
      if (Array.isArray(types) && types.length) {
        const filtered = [...new Set(types.filter(t => HISTORY_KIND_SET.has(t)))];
        if (!filtered.length) {
          throw Object.assign(new Error('Select at least one valid history record type.'), { status: 400, code: '22023' });
        }
        safeTypes = filtered;
      }
      const safeLimit = Number.isInteger(limit) && limit >= 1 && limit <= 50 ? limit : 30;
      const data = await rpc('sdl_v5_guardian_athlete_history', {
        p_athlete: athleteId,
        p_club: clubId || null,
        p_team: teamId || null,
        p_from: from || null,
        p_to: to || null,
        p_types: safeTypes,
        p_cursor: cursor ?? null,
        p_limit: safeLimit
      }, signal);
      return validateAthleteHistoryResponse(data, athleteId);
    }
  };
}
