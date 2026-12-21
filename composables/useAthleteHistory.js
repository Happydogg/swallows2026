// GEM-SDL-UX-004B-01: Guardian permanent athlete identity & consolidated history controller.
// Keys Family selection by permanent athlete_id, supports filtering & cursor pagination,
// prevents duplicate items and double-counted linked measurements, and gates media playback strictly.
import { ATHLETE_V1_ENABLED } from '../js/config.js';
import { createAthleteHistoryService, HISTORY_KINDS } from '../js/athleteHistoryService.js';
import { deduplicateHistoryMeasurements } from '../utils/dashboardUtils.js';

export function useAthleteHistory({
  auth,
  workspaceMode,
  enabled = ATHLETE_V1_ENABLED,
  service = null,
  mediaService = null,
  pageSize = 30,
  urls = globalThis.URL,
  onUnauthorized = null,
  onForbidden = null
} = {}) {
  const isEnabled = Vue.computed(() => Boolean(Vue.unref(enabled)));
  const api = service || createAthleteHistoryService({ auth, athleteV1Enabled: () => isEnabled.value });

  const athletes = Vue.ref([]);
  const athletesNextAfter = Vue.ref(null);
  const athletesLoading = Vue.ref(false);
  const athletesLoaded = Vue.ref(false);
  const selectedAthleteId = Vue.ref('');

  const filters = Vue.ref({
    clubId: '',
    teamId: '',
    from: '',
    to: '',
    types: []
  });

  const items = Vue.ref([]);
  const nextCursor = Vue.ref(null);
  const loading = Vue.ref(false);
  const loadingMore = Vue.ref(false);
  const loaded = Vue.ref(false);
  const error = Vue.ref('');
  const notice = Vue.ref('');
  const denied = Vue.ref(false);
  const authRequired = Vue.ref(false);

  // Transient authorized media playback state (never cached across sessions)
  const playbackKey = Vue.ref('');
  const playbackUrl = Vue.ref('');
  const playbackBusy = Vue.ref(false);
  const playbackError = Vue.ref('');

  // Discovered clubs/teams from unfiltered athlete records (for filter dropdowns)
  const knownClubs = Vue.ref([]);
  const knownTeams = Vue.ref([]);

  let athleteEpoch = 0;
  let historyEpoch = 0;
  let playbackEpoch = 0;
  let athleteAbort = null;
  let historyAbort = null;
  let playbackAbort = null;

  const selectedAthlete = Vue.computed(() =>
    athletes.value.find(row => row.athlete_id === selectedAthleteId.value) || null
  );

  // Deduplicated measurement progression (approved parent submission + produced official record counted once)
  const progressionItems = Vue.computed(() => deduplicateHistoryMeasurements(items.value));

  // Explicit lookup of official records linked to a parent submission ID for UI cross-badges
  const linkedOfficialBySubmissionId = Vue.computed(() => {
    const map = {};
    for (const item of items.value) {
      if (item.kind === 'official' && item.data?.submission_id) {
        map[item.data.submission_id] = item;
      }
    }
    return map;
  });

  const availableTeamsForClub = Vue.computed(() => {
    if (!filters.value.clubId) return knownTeams.value;
    return knownTeams.value.filter(t => !t.organization_id || t.organization_id === filters.value.clubId);
  });

  function clearPlayback() {
    playbackEpoch++;
    playbackAbort?.abort();
    playbackAbort = null;
    if (playbackUrl.value && typeof urls?.revokeObjectURL === 'function') {
      try { urls.revokeObjectURL(playbackUrl.value); } catch {}
    }
    playbackUrl.value = '';
    playbackKey.value = '';
    playbackBusy.value = false;
    playbackError.value = '';
  }

  function clearHistory() {
    historyEpoch++;
    historyAbort?.abort();
    historyAbort = null;
    clearPlayback();
    items.value = [];
    nextCursor.value = null;
    loading.value = false;
    loadingMore.value = false;
    loaded.value = false;
    error.value = '';
    notice.value = '';
  }

  function reset() {
    athleteEpoch++;
    athleteAbort?.abort();
    athleteAbort = null;
    clearHistory();
    athletes.value = [];
    athletesNextAfter.value = null;
    athletesLoading.value = false;
    athletesLoaded.value = false;
    selectedAthleteId.value = '';
    knownClubs.value = [];
    knownTeams.value = [];
    filters.value = { clubId: '', teamId: '', from: '', to: '', types: [] };
    denied.value = false;
    authRequired.value = false;
  }

  function mergeDiscoveredScope(rows) {
    const clubs = new Map(knownClubs.value.map(c => [c.id, c]));
    const teams = new Map(knownTeams.value.map(t => [t.id, t]));
    for (const row of rows) {
      if (row.organization_id) {
        clubs.set(row.organization_id, {
          id: row.organization_id,
          name: row.club_name || clubs.get(row.organization_id)?.name || 'Club'
        });
      }
      if (row.team_id) {
        teams.set(row.team_id, {
          id: row.team_id,
          organization_id: row.organization_id || teams.get(row.team_id)?.organization_id || null,
          name: row.team_name || teams.get(row.team_id)?.name || 'Team'
        });
      }
    }
    knownClubs.value = [...clubs.values()];
    knownTeams.value = [...teams.values()];
  }

  function handleAccessError(cause) {
    if (cause.status === 401) {
      reset();
      authRequired.value = true;
      error.value = cause.message;
      onUnauthorized?.(cause);
      return true;
    }
    if (cause.status === 403) {
      reset();
      denied.value = true;
      error.value = cause.message;
      onForbidden?.(cause);
      return true;
    }
    return false;
  }

  async function loadAthletes({ append = false, limit = 20 } = {}) {
    if (!isEnabled.value || workspaceMode?.value !== 'family' || auth?.authError?.value) return false;
    if (append && (!athletesNextAfter.value || athletesLoading.value)) return false;

    if (!append) {
      athleteAbort?.abort();
      athleteAbort = null;
    }
    const rev = ++athleteEpoch;
    const identity = auth?.captureIdentity?.();
    const controller = new AbortController();
    athleteAbort = controller;
    const isCurrent = () =>
      rev === athleteEpoch &&
      athleteAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      workspaceMode?.value === 'family';

    athletesLoading.value = true;
    error.value = '';
    denied.value = false;
    authRequired.value = false;

    try {
      const page = await api.listGuardianAthletes({
        after: append ? athletesNextAfter.value : null,
        limit,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      if (append) {
        const seen = new Set(athletes.value.map(a => a.athlete_id));
        const fresh = page.items.filter(a => !seen.has(a.athlete_id));
        athletes.value = [...athletes.value, ...fresh];
      } else {
        athletes.value = page.items;
      }
      athletesNextAfter.value = page.next_after;
      athletesLoaded.value = true;
      if (selectedAthleteId.value && !athletes.value.some(a => a.athlete_id === selectedAthleteId.value)) {
        selectedAthleteId.value = '';
        clearHistory();
      }
      if (!selectedAthleteId.value && athletes.value.length) {
        selectedAthleteId.value = athletes.value[0].athlete_id;
      }
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (!handleAccessError(cause)) {
        error.value = cause.message || 'Could not load linked athletes.';
      }
      return false;
    } finally {
      if (athleteAbort === controller) {
        athletesLoading.value = false;
        athleteAbort = null;
      }
    }
  }

  async function loadHistory({ append = false, limit = pageSize } = {}) {
    if (!isEnabled.value || workspaceMode?.value !== 'family' || auth?.authError?.value) return false;
    const athleteId = selectedAthleteId.value;
    if (!athleteId) {
      clearHistory();
      return false;
    }
    if (append && (!nextCursor.value || loading.value || loadingMore.value)) return false;

    const filterSnapshot = {
      clubId: filters.value.clubId || null,
      teamId: filters.value.teamId || null,
      from: filters.value.from || null,
      to: filters.value.to || null,
      types: filters.value.types.length ? [...filters.value.types] : null
    };

    if (!append) {
      historyAbort?.abort();
      historyAbort = null;
      clearPlayback();
      items.value = [];
      nextCursor.value = null;
      loaded.value = false;
    }

    const rev = ++historyEpoch;
    const identity = auth?.captureIdentity?.();
    const controller = new AbortController();
    historyAbort = controller;
    const cursorToSend = append ? nextCursor.value : null;

    const isCurrent = () =>
      rev === historyEpoch &&
      historyAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      workspaceMode?.value === 'family' &&
      selectedAthleteId.value === athleteId;

    if (append) loadingMore.value = true;
    else loading.value = true;
    error.value = '';
    notice.value = '';

    try {
      const page = await api.fetchAthleteHistory({
        athleteId,
        ...filterSnapshot,
        cursor: cursorToSend,
        limit,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      mergeDiscoveredScope(page.items);
      if (append) {
        const seen = new Set(items.value.map(row => row.key));
        const fresh = page.items.filter(row => !seen.has(row.key));
        items.value = [...items.value, ...fresh];
      } else {
        items.value = page.items;
      }
      nextCursor.value = page.next_cursor;
      loaded.value = true;
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (!handleAccessError(cause)) {
        if (cause.status === 400) {
          // Invalid cursor/filter -> clear cursor cleanly
          nextCursor.value = null;
        }
        error.value = cause.message || 'Could not load consolidated athlete history.';
      }
      return false;
    } finally {
      if (historyAbort === controller) {
        loading.value = false;
        loadingMore.value = false;
        historyAbort = null;
      }
    }
  }

  function selectAthlete(athleteId) {
    if (!athleteId || athleteId === selectedAthleteId.value) return Promise.resolve(false);
    selectedAthleteId.value = athleteId;
    knownClubs.value = [];
    knownTeams.value = [];
    filters.value = { clubId: '', teamId: '', from: '', to: '', types: [] };
    clearHistory();
    return loadHistory({ append: false });
  }

  function updateFilters(patch = {}) {
    const next = { ...filters.value, ...patch };
    if (patch.clubId !== undefined && patch.clubId !== filters.value.clubId) {
      // Clear team filter if it no longer belongs to the selected club
      const validTeam = knownTeams.value.some(t => t.id === next.teamId && (!next.clubId || t.organization_id === next.clubId));
      if (!validTeam) next.teamId = '';
    }
    filters.value = next;
    // Always clear opaque cursor when filters change
    nextCursor.value = null;
    return loadHistory({ append: false });
  }

  function toggleTypeFilter(kind) {
    if (!HISTORY_KINDS.includes(kind)) return Promise.resolve(false);
    const current = filters.value.types;
    const nextTypes = current.includes(kind)
      ? current.filter(k => k !== kind)
      : [...current, kind];
    return updateFilters({ types: nextTypes });
  }

  function clearFilters() {
    return updateFilters({ clubId: '', teamId: '', from: '', to: '', types: [] });
  }

  function loadMore() {
    return loadHistory({ append: true });
  }

  // Strictly obey V1 playback indicators: never construct unauthorized playback or download URLs.
  function canPlayPrivate(item) {
    if (!item) return false;
    if (item.kind === 'video') return item.data?.private_playback === true;
    return Boolean(item.data?.evidence_video_id && item.data?.evidence_private_playback === true);
  }

  function sharedTeamFor(item) {
    if (!item) return null;
    if (item.kind === 'video') return item.data?.shared_team_id || null;
    return item.data?.evidence_video_id ? (item.data?.evidence_shared_team_id || null) : null;
  }

  function mediaIdFor(item) {
    if (!item) return null;
    return item.kind === 'video' ? item.id : (item.data?.evidence_video_id || null);
  }

  async function playHistoryMedia(item, mode = 'auto') {
    const mediaId = mediaIdFor(item);
    const allowPrivate = canPlayPrivate(item);
    const sharedTeam = sharedTeamFor(item);
    if (!mediaId || (!allowPrivate && !sharedTeam)) {
      playbackError.value = 'Playback is unavailable for this historical or unpermitted video record.';
      return false;
    }
    if (!mediaService) {
      playbackError.value = 'Private media service is unavailable in this environment.';
      return false;
    }

    const useShared = mode === 'shared' || (mode === 'auto' && !allowPrivate && Boolean(sharedTeam));
    if (useShared && !sharedTeam) {
      playbackError.value = 'Approved team playback is unavailable for this video.';
      return false;
    }

    clearPlayback();
    const rev = ++playbackEpoch;
    const identity = auth?.captureIdentity?.();
    const controller = new AbortController();
    playbackAbort = controller;
    playbackBusy.value = true;
    playbackKey.value = item.key;

    const isCurrent = () =>
      rev === playbackEpoch &&
      playbackAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      workspaceMode?.value === 'family';

    try {
      const blob = useShared
        ? await mediaService.sharedPlayback(mediaId, sharedTeam, { signal: controller.signal })
        : await mediaService.submissionPlayback(mediaId, { signal: controller.signal });
      if (!isCurrent()) return false;
      playbackUrl.value = urls.createObjectURL(blob);
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        playbackKey.value = '';
        playbackError.value = 'Video playback permission changed or is unavailable. Refresh history to update status.';
      } else {
        playbackError.value = cause.message || 'Unable to stream authorized video.';
      }
      return false;
    } finally {
      if (playbackAbort === controller) {
        playbackBusy.value = false;
        playbackAbort = null;
      }
    }
  }

  async function downloadSharedMedia(item) {
    const mediaId = mediaIdFor(item);
    const sharedTeam = sharedTeamFor(item);
    if (!mediaId || !sharedTeam || !mediaService) {
      playbackError.value = 'Authorized team download is not available for this video.';
      return null;
    }
    const identity = auth?.captureIdentity?.();
    try {
      const blob = await mediaService.sharedDownload(mediaId, sharedTeam);
      if (identity && !auth.isCurrentIdentity(identity)) return null;
      return blob;
    } catch (cause) {
      playbackError.value = cause.message || 'Download is not authorized for this video.';
      return null;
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
    historyKinds: HISTORY_KINDS,
    athletes,
    athletesNextAfter,
    athletesLoading,
    athletesLoaded,
    selectedAthleteId,
    selectedAthlete,
    filters,
    items,
    progressionItems,
    linkedOfficialBySubmissionId,
    nextCursor,
    knownClubs,
    knownTeams,
    availableTeamsForClub,
    loading,
    loadingMore,
    loaded,
    error,
    notice,
    denied,
    authRequired,
    playbackKey,
    playbackUrl,
    playbackBusy,
    playbackError,
    loadAthletes,
    loadHistory,
    selectAthlete,
    updateFilters,
    toggleTypeFilter,
    clearFilters,
    loadMore,
    canPlayPrivate,
    sharedTeamFor,
    playHistoryMedia,
    downloadSharedMedia,
    clearPlayback,
    clearHistory,
    reset,
    dispose
  };
}
