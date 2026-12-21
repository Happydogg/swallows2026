// GEM-SDL-UX-004B-01: Independent Club Profile & Team Profile Approval controller.
// Uses exact expected snapshots for sdl_v5_review_club_profile and sdl_v5_review_team_profile
// so Team A edits never invalidate Team B approval, and club edits stay separate from team edits.
import { ATHLETE_V1_ENABLED } from '../js/config.js';
import { createAthleteEnrollmentService } from '../js/athleteEnrollmentService.js';

export function useProfileApproval({
  auth,
  enabled = ATHLETE_V1_ENABLED,
  service = null,
  onUpdated = () => {},
  onUnauthorized = null,
  onForbidden = null
} = {}) {
  const isEnabled = Vue.computed(() => Boolean(Vue.unref(enabled)));
  const api = service || createAthleteEnrollmentService({ auth, athleteV1Enabled: () => isEnabled.value });

  const playerId = Vue.ref('');
  const teamId = Vue.ref('');
  const profile = Vue.ref(null);
  const clubConfirmed = Vue.ref(false);
  const teamConfirmed = Vue.ref(false);
  const loading = Vue.ref(false);
  const busy = Vue.ref(false);
  const error = Vue.ref('');
  const notice = Vue.ref('');
  const denied = Vue.ref(false);

  let epoch = 0;
  let activeAbort = null;

  function reset() {
    epoch++;
    activeAbort?.abort();
    activeAbort = null;
    playerId.value = '';
    teamId.value = '';
    profile.value = null;
    clubConfirmed.value = false;
    teamConfirmed.value = false;
    loading.value = false;
    busy.value = false;
    error.value = '';
    notice.value = '';
    denied.value = false;
  }

  async function loadProfile(targetPlayerId, targetTeamId = null) {
    if (!isEnabled.value || !targetPlayerId || auth?.authError?.value) {
      reset();
      return false;
    }
    const rev = ++epoch;
    const identity = auth?.captureIdentity?.();
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;

    playerId.value = targetPlayerId;
    teamId.value = targetTeamId || '';
    clubConfirmed.value = false;
    teamConfirmed.value = false;
    loading.value = true;
    error.value = '';
    denied.value = false;

    const isCurrent = () =>
      rev === epoch &&
      activeAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      playerId.value === targetPlayerId &&
      teamId.value === (targetTeamId || '');

    try {
      const data = await api.fetchBaseballProfile({
        playerId: targetPlayerId,
        teamId: targetTeamId || null,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      profile.value = data;
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      profile.value = null;
      if (cause.status === 401) {
        reset();
        error.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        denied.value = true;
        error.value = cause.message;
        onForbidden?.(cause);
      } else {
        error.value = cause.message || 'Could not load baseball profile approval status.';
      }
      return false;
    } finally {
      if (activeAbort === controller) {
        activeAbort = null;
        loading.value = false;
      }
    }
  }

  async function reviewClub(approved) {
    const snap = profile.value;
    if (!isEnabled.value || busy.value || !snap || !playerId.value) return false;
    if (approved && !clubConfirmed.value) {
      error.value = 'Confirm that you reviewed the club display fields (name, bats, throws) before approving.';
      return false;
    }
    const targetPlayer = playerId.value;
    const targetTeam = teamId.value || null;
    const rev = ++epoch;
    const identity = auth?.captureIdentity?.();
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const isCurrent = () =>
      rev === epoch &&
      activeAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      playerId.value === targetPlayer;

    busy.value = true;
    error.value = '';
    notice.value = '';
    try {
      await api.reviewClubProfile({
        playerId: targetPlayer,
        approved,
        expectedClubProfile: approved ? snap.club_profile : null,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      activeAbort = null;
      busy.value = false;
      await loadProfile(targetPlayer, targetTeam);
      notice.value = approved
        ? 'Club profile approved. Team jersey/position approval and guardian consent remain separate.'
        : 'Club profile approval revoked. Team assignments are preserved.';
      onUpdated({ scope: 'club', playerId: targetPlayer, teamId: targetTeam, approved });
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      activeAbort = null;
      busy.value = false;
      if (cause.status === 409) {
        await loadProfile(targetPlayer, targetTeam);
        error.value = 'Club profile changed before approval was saved. Latest snapshot reloaded — review before approving again.';
      } else if (cause.status === 401) {
        reset();
        error.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        reset();
        denied.value = true;
        error.value = cause.message;
        onForbidden?.(cause);
      } else {
        error.value = cause.message || 'Could not save club profile approval.';
      }
      return false;
    }
  }

  async function reviewTeam(approved) {
    const snap = profile.value;
    const targetTeam = teamId.value || snap?.team_id || '';
    if (!isEnabled.value || busy.value || !snap || !playerId.value || !targetTeam) {
      if (!targetTeam) error.value = 'Select a specific team before reviewing its jersey and position.';
      return false;
    }
    if (approved && !teamConfirmed.value) {
      error.value = 'Confirm that you reviewed this team’s jersey and position before approving.';
      return false;
    }
    const targetPlayer = playerId.value;
    const rev = ++epoch;
    const identity = auth?.captureIdentity?.();
    activeAbort?.abort();
    const controller = new AbortController();
    activeAbort = controller;
    const isCurrent = () =>
      rev === epoch &&
      activeAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      playerId.value === targetPlayer &&
      (teamId.value || snap?.team_id) === targetTeam;

    busy.value = true;
    error.value = '';
    notice.value = '';
    try {
      await api.reviewTeamProfile({
        playerId: targetPlayer,
        teamId: targetTeam,
        approved,
        expectedTeamProfile: approved ? snap.team_profile : null,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      activeAbort = null;
      busy.value = false;
      await loadProfile(targetPlayer, targetTeam);
      notice.value = approved
        ? 'Team jersey and position approved for this team only. Other teams remain independent.'
        : 'Team profile approval revoked for this team only. Other teams and club profile remain independent.';
      onUpdated({ scope: 'team', playerId: targetPlayer, teamId: targetTeam, approved });
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      activeAbort = null;
      busy.value = false;
      if (cause.status === 409) {
        await loadProfile(targetPlayer, targetTeam);
        error.value = 'Team jersey or position changed before approval was saved. Latest snapshot reloaded — review before approving again.';
      } else if (cause.status === 401) {
        reset();
        error.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        reset();
        denied.value = true;
        error.value = cause.message;
        onForbidden?.(cause);
      } else {
        error.value = cause.message || 'Could not save team profile approval.';
      }
      return false;
    }
  }

  function dispose() {
    reset();
  }

  if (typeof Vue.getCurrentInstance === 'function' ? Vue.getCurrentInstance() : true) {
    Vue.onUnmounted(dispose);
  }

  return {
    enabled: isEnabled,
    playerId,
    teamId,
    profile,
    clubConfirmed,
    teamConfirmed,
    loading,
    busy,
    error,
    notice,
    denied,
    loadProfile,
    reviewClub,
    reviewTeam,
    reset,
    dispose
  };
}
