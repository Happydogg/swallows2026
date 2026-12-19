// CAL-04/05: Reactive Calendar controller for Home, Team Hub, and Team Settings.
// Enforces explicit per-workspace team subsets, opaque bindings, idempotent request IDs,
// versioned mutations, 5-minute refresh cooldown, and strict late-result / scope-change cleanup.
import { CALENDAR_FEATURES_ENABLED } from '../js/config.js';
import {
  createCalendarService,
  generateCalendarRequestId,
  isValidIsoTimestamp,
  isValidUuid,
  formatTimestamp
} from '../js/calendarService.js';

export function useCalendarWorkspace({
  auth,
  workspaceMode,
  activeTab,
  familyTeamIds = Vue.computed(() => []),
  coachTeamIds = Vue.computed(() => []),
  managedRole = Vue.computed(() => ''),
  enabled = CALENDAR_FEATURES_ENABLED,
  service = createCalendarService(),
  teamPageSize = 25,
  pollIntervalMs = 15000,
  now = () => Date.now(),
  onUnauthorized = null,
  onForbidden = null
} = {}) {
  const isEnabled = Vue.computed(() => Boolean(Vue.unref(enabled)));

  // ---- Home state (CAL-04: Family & Coach, max 3 events) ----
  const homeTeams = Vue.ref([]);
  const homeEvents = Vue.ref([]);
  const homeServerTime = Vue.ref(null);
  const homeLoading = Vue.ref(false);
  const homeLoaded = Vue.ref(false);
  const homeError = Vue.ref('');
  const homeDenied = Vue.ref(false);
  const homeAuthRequired = Vue.ref(false);

  let homeEpoch = 0;
  let homeAbort = null;

  // ---- Team Hub state (CAL-04: Full chronological schedule + paging) ----
  const teamSelectedId = Vue.ref('');
  const teamMeta = Vue.ref(null);
  const teamEvents = Vue.ref([]);
  const teamNextCursor = Vue.ref(null);
  const teamServerTime = Vue.ref(null);
  const teamLoading = Vue.ref(false);
  const teamLoadingMore = Vue.ref(false);
  const teamLoaded = Vue.ref(false);
  const teamError = Vue.ref('');
  const teamNotice = Vue.ref('');
  const teamDenied = Vue.ref(false);
  const teamAuthRequired = Vue.ref(false);

  let teamEpoch = 0;
  let teamAbort = null;
  let teamPollTimer = null;

  // ---- Team Settings state (CAL-05: Club Admin / Team Manager only) ----
  const settingsTeamId = Vue.ref('');
  const settingsTeamMeta = Vue.ref(null);
  const settingsVersion = Vue.ref('');
  const settingsBindingId = Vue.ref(null);
  const settingsDraftBindingId = Vue.ref('');
  const settingsBindingChoices = Vue.ref([]);
  const settingsLastAttemptAt = Vue.ref(null);
  const settingsLastSuccessfulAt = Vue.ref(null);
  const settingsCooldownSeconds = Vue.ref(300);
  const settingsRetryAt = Vue.ref(null);
  const settingsServerTime = Vue.ref(null);
  const settingsLoading = Vue.ref(false);
  const settingsLoaded = Vue.ref(false);
  const settingsBusy = Vue.ref(false);
  const settingsRefreshBusy = Vue.ref(false);
  const settingsError = Vue.ref('');
  const settingsNotice = Vue.ref('');
  const settingsDenied = Vue.ref(false);
  const settingsAuthRequired = Vue.ref(false);
  const settingsDisconnectConfirm = Vue.ref(false);

  let settingsEpoch = 0;
  let settingsAbort = null;
  let settingsWriteAbort = null;
  let settingsPollTimer = null;
  let configureIntent = { key: '', requestId: '' };
  let refreshIntent = { key: '', requestId: '' };

  // Cooldown ticker
  const clockMs = Vue.ref(now());
  let cooldownTimer = null;

  const homeTeamIds = Vue.computed(() => {
    const mode = workspaceMode?.value;
    const raw = mode === 'family'
      ? (familyTeamIds?.value || [])
      : mode === 'coach'
        ? (coachTeamIds?.value || [])
        : [];
    return [...new Set(raw.filter(isValidUuid))].slice(0, 50);
  });

  const canManageSettings = Vue.computed(() =>
    isEnabled.value &&
    ['club_admin', 'manager'].includes(managedRole?.value) &&
    !auth?.authError?.value
  );

  const cooldownRemainingSeconds = Vue.computed(() => {
    if (!isValidIsoTimestamp(settingsRetryAt.value)) return 0;
    const diff = Date.parse(settingsRetryAt.value) - clockMs.value;
    return diff > 0 ? Math.ceil(diff / 1000) : 0;
  });

  const isRefreshCooldownActive = Vue.computed(() => cooldownRemainingSeconds.value > 0);

  function stopCooldownTicker() {
    if (cooldownTimer !== null) {
      clearInterval(cooldownTimer);
      cooldownTimer = null;
    }
  }

  function syncCooldownTicker() {
    clockMs.value = now();
    stopCooldownTicker();
    if (!isValidIsoTimestamp(settingsRetryAt.value)) return;
    if (Date.parse(settingsRetryAt.value) <= clockMs.value) return;
    if (pollIntervalMs <= 0) return;
    cooldownTimer = setInterval(() => {
      clockMs.value = now();
      if (!isValidIsoTimestamp(settingsRetryAt.value) || Date.parse(settingsRetryAt.value) <= clockMs.value) {
        stopCooldownTicker();
      }
    }, 1000);
  }

  function stopTeamPoll() {
    if (teamPollTimer !== null) {
      clearTimeout(teamPollTimer);
      teamPollTimer = null;
    }
  }

  function stopSettingsPoll() {
    if (settingsPollTimer !== null) {
      clearTimeout(settingsPollTimer);
      settingsPollTimer = null;
    }
  }

  function clearHome() {
    homeEpoch++;
    homeAbort?.abort();
    homeAbort = null;
    homeTeams.value = [];
    homeEvents.value = [];
    homeServerTime.value = null;
    homeLoading.value = false;
    homeLoaded.value = false;
    homeError.value = '';
    homeDenied.value = false;
    homeAuthRequired.value = false;
  }

  function clearTeam() {
    teamEpoch++;
    teamAbort?.abort();
    teamAbort = null;
    stopTeamPoll();
    teamSelectedId.value = '';
    teamMeta.value = null;
    teamEvents.value = [];
    teamNextCursor.value = null;
    teamServerTime.value = null;
    teamLoading.value = false;
    teamLoadingMore.value = false;
    teamLoaded.value = false;
    teamError.value = '';
    teamNotice.value = '';
    teamDenied.value = false;
    teamAuthRequired.value = false;
  }

  function clearSettings() {
    settingsEpoch++;
    settingsAbort?.abort();
    settingsAbort = null;
    settingsWriteAbort?.abort();
    settingsWriteAbort = null;
    stopSettingsPoll();
    stopCooldownTicker();
    configureIntent = { key: '', requestId: '' };
    refreshIntent = { key: '', requestId: '' };
    settingsTeamId.value = '';
    settingsTeamMeta.value = null;
    settingsVersion.value = '';
    settingsBindingId.value = null;
    settingsDraftBindingId.value = '';
    settingsBindingChoices.value = [];
    settingsLastAttemptAt.value = null;
    settingsLastSuccessfulAt.value = null;
    settingsCooldownSeconds.value = 300;
    settingsRetryAt.value = null;
    settingsServerTime.value = null;
    settingsLoading.value = false;
    settingsLoaded.value = false;
    settingsBusy.value = false;
    settingsRefreshBusy.value = false;
    settingsError.value = '';
    settingsNotice.value = '';
    settingsDenied.value = false;
    settingsAuthRequired.value = false;
    settingsDisconnectConfirm.value = false;
  }

  function reset() {
    clearHome();
    clearTeam();
    clearSettings();
  }

  function applySettingsPayload(payload, teamId) {
    settingsTeamId.value = teamId;
    settingsTeamMeta.value = payload.teams.find(t => t.teamId === teamId) || payload.teams[0] || null;
    settingsVersion.value = payload.version;
    settingsBindingId.value = payload.bindingId;
    settingsBindingChoices.value = payload.bindingChoices;
    if (payload.bindingId && payload.bindingChoices.some(c => c.id === payload.bindingId)) {
      settingsDraftBindingId.value = payload.bindingId;
    } else if (payload.bindingChoices.length === 1) {
      settingsDraftBindingId.value = payload.bindingChoices[0].id;
    } else if (!payload.bindingChoices.some(c => c.id === settingsDraftBindingId.value)) {
      settingsDraftBindingId.value = payload.bindingChoices[0]?.id || '';
    }
    settingsLastAttemptAt.value = payload.lastAttemptAt;
    settingsLastSuccessfulAt.value = payload.lastSuccessfulAt;
    settingsCooldownSeconds.value = payload.cooldownSeconds;
    settingsRetryAt.value = payload.retryAt;
    settingsServerTime.value = payload.serverTime;
    settingsLoaded.value = true;
    settingsDenied.value = false;
    settingsAuthRequired.value = false;
    syncCooldownTicker();

    stopSettingsPoll();
    if (pollIntervalMs > 0 && settingsTeamMeta.value?.refreshInProgress) {
      const targetTeam = teamId;
      const rev = settingsEpoch;
      settingsPollTimer = setTimeout(() => {
        if (rev === settingsEpoch && settingsTeamId.value === targetTeam && !settingsBusy.value && !settingsRefreshBusy.value) {
          void loadSettings(targetTeam, { silent: true });
        }
      }, pollIntervalMs);
    }
  }

  async function loadHome({ teamIdsOverride = null } = {}) {
    if (!isEnabled.value) return false;
    const mode = workspaceMode?.value;
    if (!['family', 'coach'].includes(mode) || auth?.authError?.value) {
      clearHome();
      return false;
    }
    const scopedIds = teamIdsOverride !== null
      ? [...new Set((teamIdsOverride || []).filter(isValidUuid))].slice(0, 50)
      : homeTeamIds.value;

    homeAbort?.abort();
    homeAbort = null;
    const rev = ++homeEpoch;
    const identity = auth?.captureIdentity?.();
    const signature = `${mode}:${scopedIds.join(',')}`;

    if (!scopedIds.length) {
      homeTeams.value = [];
      homeEvents.value = [];
      homeServerTime.value = null;
      homeLoading.value = false;
      homeLoaded.value = true;
      homeError.value = '';
      homeDenied.value = false;
      homeAuthRequired.value = false;
      return true;
    }

    const controller = new AbortController();
    homeAbort = controller;
    const isCurrent = () =>
      rev === homeEpoch &&
      homeAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      workspaceMode?.value === mode &&
      (teamIdsOverride !== null || `${workspaceMode?.value}:${homeTeamIds.value.join(',')}` === signature);

    homeLoading.value = true;
    homeError.value = '';
    homeDenied.value = false;
    homeAuthRequired.value = false;

    try {
      const payload = await service.fetchHome({ teamIds: scopedIds, signal: controller.signal });
      if (!isCurrent()) return false;
      homeTeams.value = payload.teams;
      homeEvents.value = payload.events.slice(0, 3);
      homeServerTime.value = payload.serverTime;
      homeLoaded.value = true;
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      homeTeams.value = [];
      homeEvents.value = [];
      homeServerTime.value = null;
      homeLoaded.value = false;
      if (cause.status === 401) {
        homeAuthRequired.value = true;
        homeError.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        homeDenied.value = true;
        homeError.value = cause.message;
        onForbidden?.(cause);
      } else {
        homeError.value = cause.message || 'Could not load upcoming team events.';
      }
      return false;
    } finally {
      if (homeAbort === controller) {
        homeLoading.value = false;
        homeAbort = null;
      }
    }
  }

  async function loadTeam(teamId, { append = false, _conflictRetried = false, silent = false } = {}) {
    if (!isEnabled.value) return false;
    const mode = workspaceMode?.value;
    if (!['family', 'coach', 'admin', 'manager'].includes(mode) || auth?.authError?.value || !isValidUuid(teamId)) {
      if (!append) clearTeam();
      return false;
    }
    if (append && (teamLoading.value || teamLoadingMore.value || !teamNextCursor.value || teamSelectedId.value !== teamId)) {
      return false;
    }

    if (!append) {
      teamAbort?.abort();
      teamAbort = null;
      stopTeamPoll();
      if (teamSelectedId.value !== teamId) {
        teamEvents.value = [];
        teamMeta.value = null;
        teamNextCursor.value = null;
        teamLoaded.value = false;
        teamNotice.value = '';
      }
      teamSelectedId.value = teamId;
    }

    const rev = ++teamEpoch;
    const identity = auth?.captureIdentity?.();
    const controller = new AbortController();
    teamAbort = controller;
    const cursorToUse = append ? teamNextCursor.value : null;

    const isCurrent = () =>
      rev === teamEpoch &&
      teamAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      workspaceMode?.value === mode &&
      teamSelectedId.value === teamId;

    if (append) teamLoadingMore.value = true;
    else if (!silent) teamLoading.value = true;
    teamError.value = '';
    if (!append && !_conflictRetried && !silent) teamNotice.value = '';
    teamDenied.value = false;
    teamAuthRequired.value = false;

    try {
      const payload = await service.fetchTeam({
        teamId,
        cursor: cursorToUse,
        limit: teamPageSize,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      const summary = payload.teams.find(t => t.teamId === teamId) || payload.teams[0] || null;
      teamMeta.value = summary;
      teamServerTime.value = payload.serverTime;
      if (append) {
        const seen = new Set(teamEvents.value.map(ev => ev.id));
        const fresh = payload.events.filter(ev => !seen.has(ev.id));
        teamEvents.value = [...teamEvents.value, ...fresh];
      } else {
        teamEvents.value = payload.events;
      }
      teamNextCursor.value = payload.nextCursor;
      teamLoaded.value = true;

      stopTeamPoll();
      if (pollIntervalMs > 0 && summary?.refreshInProgress) {
        const pollRev = teamEpoch;
        teamPollTimer = setTimeout(() => {
          if (pollRev === teamEpoch && teamSelectedId.value === teamId && !teamLoading.value && !teamLoadingMore.value) {
            void loadTeam(teamId, { append: false, silent: true });
          }
        }, pollIntervalMs);
      }
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 409 && append && !_conflictRetried) {
        // Contract: on 409 during paging, restart cleanly at page 1.
        teamAbort = null;
        teamLoadingMore.value = false;
        teamNextCursor.value = null;
        teamEvents.value = [];
        teamNotice.value = 'Schedule updated while browsing. Reloaded from page 1.';
        return loadTeam(teamId, { append: false, _conflictRetried: true });
      }
      if (!append) {
        teamMeta.value = null;
        teamEvents.value = [];
        teamNextCursor.value = null;
        teamLoaded.value = false;
      }
      if (cause.status === 401) {
        teamEvents.value = [];
        teamMeta.value = null;
        teamNextCursor.value = null;
        teamAuthRequired.value = true;
        teamError.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        teamEvents.value = [];
        teamMeta.value = null;
        teamNextCursor.value = null;
        teamDenied.value = true;
        teamError.value = cause.message;
        onForbidden?.(cause);
      } else if (cause.status === 409) {
        teamNextCursor.value = null;
        teamError.value = 'Schedule snapshot changed. Tap Refresh to reload from page 1.';
      } else {
        teamError.value = cause.message || 'Could not load the team schedule.';
      }
      return false;
    } finally {
      if (teamAbort === controller) {
        teamLoading.value = false;
        teamLoadingMore.value = false;
        teamAbort = null;
      }
    }
  }

  function loadMoreTeam() {
    if (!teamSelectedId.value || !teamNextCursor.value) return Promise.resolve(false);
    return loadTeam(teamSelectedId.value, { append: true });
  }

  async function loadSettings(teamId, { silent = false } = {}) {
    if (!canManageSettings.value || !isValidUuid(teamId)) {
      clearSettings();
      return false;
    }
    const roleSnapshot = managedRole?.value;
    settingsAbort?.abort();
    settingsAbort = null;
    stopSettingsPoll();

    if (settingsTeamId.value !== teamId) {
      configureIntent = { key: '', requestId: '' };
      refreshIntent = { key: '', requestId: '' };
      settingsDisconnectConfirm.value = false;
      settingsNotice.value = '';
    }
    settingsTeamId.value = teamId;

    const rev = ++settingsEpoch;
    const identity = auth?.captureIdentity?.();
    const controller = new AbortController();
    settingsAbort = controller;

    const isCurrent = () =>
      rev === settingsEpoch &&
      settingsAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      managedRole?.value === roleSnapshot &&
      settingsTeamId.value === teamId;

    if (!silent) {
      settingsLoading.value = true;
      settingsError.value = '';
    }
    settingsDenied.value = false;
    settingsAuthRequired.value = false;

    try {
      const payload = await service.fetchSettings({ teamId, signal: controller.signal });
      if (!isCurrent()) return false;
      applySettingsPayload(payload, teamId);
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsAuthRequired.value = true;
        settingsError.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsDenied.value = true;
        settingsError.value = cause.message;
        onForbidden?.(cause);
      } else {
        settingsError.value = cause.message || 'Could not load team calendar settings.';
      }
      return false;
    } finally {
      if (settingsAbort === controller) {
        settingsLoading.value = false;
        settingsAbort = null;
      }
    }
  }

  async function configureCalendar(targetBindingId) {
    const teamId = settingsTeamId.value;
    if (!canManageSettings.value || !isValidUuid(teamId) || !settingsLoaded.value || settingsBusy.value || settingsRefreshBusy.value) {
      return false;
    }
    const normalizedBinding = targetBindingId === null ? null : String(targetBindingId || '');
    if (normalizedBinding !== null && !settingsBindingChoices.value.some(choice => choice.id === normalizedBinding)) {
      settingsError.value = 'Choose an approved calendar from the list before saving.';
      return false;
    }

    const version = settingsVersion.value;
    const intentKey = `${teamId}|${normalizedBinding ?? 'disconnect'}|${version}`;
    if (configureIntent.key !== intentKey || !isValidUuid(configureIntent.requestId)) {
      configureIntent = { key: intentKey, requestId: generateCalendarRequestId() };
    }
    const requestId = configureIntent.requestId;
    const roleSnapshot = managedRole?.value;
    const rev = ++settingsEpoch;
    const identity = auth?.captureIdentity?.();
    settingsWriteAbort?.abort();
    const controller = new AbortController();
    settingsWriteAbort = controller;

    const isCurrent = () =>
      rev === settingsEpoch &&
      settingsWriteAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      managedRole?.value === roleSnapshot &&
      settingsTeamId.value === teamId;

    settingsBusy.value = true;
    settingsError.value = '';
    settingsNotice.value = '';

    const wasConnected = Boolean(settingsBindingId.value);
    try {
      const payload = await service.configure({
        teamId,
        bindingId: normalizedBinding,
        expectedVersion: version,
        requestId,
        signal: controller.signal
      });
      if (!isCurrent()) return false;
      configureIntent = { key: '', requestId: '' };
      settingsDisconnectConfirm.value = false;
      applySettingsPayload(payload, teamId);
      if (normalizedBinding === null) {
        settingsNotice.value = 'Calendar disconnected. Schedule events are no longer shown for this team.';
      } else {
        const label = payload.bindingChoices.find(c => c.id === normalizedBinding)?.label || 'Approved calendar';
        settingsNotice.value = wasConnected
          ? `Switched team calendar to ${label}. Sync queued.`
          : `Connected ${label}. Initial sync is now running.`;
      }
      if (teamSelectedId.value === teamId) {
        void loadTeam(teamId, { append: false, silent: true });
      }
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsAuthRequired.value = true;
        settingsError.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsDenied.value = true;
        settingsError.value = cause.message;
        onForbidden?.(cause);
      } else if (cause.status === 409) {
        // Contract: on 409 reload settings before submitting a new mutation; never auto-replay.
        configureIntent = { key: '', requestId: '' };
        settingsDisconnectConfirm.value = false;
        settingsWriteAbort = null;
        settingsBusy.value = false;
        await loadSettings(teamId, { silent: true });
        settingsError.value = 'Calendar settings changed in another session. Latest settings loaded — review before submitting again.';
      } else {
        // Keep configureIntent so a user retry of this same intent reuses the exact requestId.
        settingsError.value = cause.message || 'Could not save calendar settings. You can safely retry.';
      }
      return false;
    } finally {
      if (settingsWriteAbort === controller) {
        settingsWriteAbort = null;
        settingsBusy.value = false;
      }
    }
  }

  async function refreshCalendar() {
    const teamId = settingsTeamId.value;
    const state = settingsTeamMeta.value?.state;
    if (
      !canManageSettings.value ||
      !isValidUuid(teamId) ||
      !settingsLoaded.value ||
      settingsBusy.value ||
      settingsRefreshBusy.value ||
      ['not_configured', 'disconnected'].includes(state) ||
      isRefreshCooldownActive.value
    ) {
      return false;
    }

    const intentKey = `${teamId}|refresh|${settingsVersion.value}|${settingsRetryAt.value || ''}`;
    if (refreshIntent.key !== intentKey || !isValidUuid(refreshIntent.requestId)) {
      refreshIntent = { key: intentKey, requestId: generateCalendarRequestId() };
    }
    const requestId = refreshIntent.requestId;
    const roleSnapshot = managedRole?.value;
    const rev = ++settingsEpoch;
    const identity = auth?.captureIdentity?.();
    settingsWriteAbort?.abort();
    const controller = new AbortController();
    settingsWriteAbort = controller;

    const isCurrent = () =>
      rev === settingsEpoch &&
      settingsWriteAbort === controller &&
      (!identity || auth.isCurrentIdentity(identity)) &&
      managedRole?.value === roleSnapshot &&
      settingsTeamId.value === teamId;

    settingsRefreshBusy.value = true;
    settingsError.value = '';
    settingsNotice.value = '';

    try {
      const payload = await service.refresh({ teamId, requestId, signal: controller.signal });
      if (!isCurrent()) return false;
      refreshIntent = { key: '', requestId: '' };
      applySettingsPayload(payload, teamId);
      settingsNotice.value = 'Refresh queued. Schedule will update automatically once sync completes.';
      if (teamSelectedId.value === teamId) {
        void loadTeam(teamId, { append: false, silent: true });
      }
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsAuthRequired.value = true;
        settingsError.value = cause.message;
        onUnauthorized?.(cause);
      } else if (cause.status === 403) {
        clearSettings();
        settingsTeamId.value = teamId;
        settingsDenied.value = true;
        settingsError.value = cause.message;
        onForbidden?.(cause);
      } else if (cause.status === 429) {
        refreshIntent = { key: '', requestId: '' };
        const retryAt = cause.retryAt || new Date(now() + (settingsCooldownSeconds.value || 300) * 1000).toISOString();
        settingsRetryAt.value = retryAt;
        syncCooldownTicker();
        const formatted = formatTimestamp(retryAt);
        settingsError.value = formatted
          ? `Refresh cooldown active. You can refresh again after ${formatted}.`
          : 'Refresh cooldown is active. Please wait before trying again.';
      } else if (cause.status === 409) {
        refreshIntent = { key: '', requestId: '' };
        settingsWriteAbort = null;
        settingsRefreshBusy.value = false;
        await loadSettings(teamId, { silent: true });
        settingsError.value = 'Calendar connection changed or was disconnected. Latest settings loaded.';
      } else {
        // Keep refreshIntent so a network retry reuses the same requestId.
        settingsError.value = cause.message || 'Could not queue calendar refresh. You can safely retry.';
      }
      return false;
    } finally {
      if (settingsWriteAbort === controller) {
        settingsWriteAbort = null;
        settingsRefreshBusy.value = false;
      }
    }
  }

  // Automatically react to workspace/tab/team changes when enabled.
  Vue.watch(
    () => [isEnabled.value, workspaceMode?.value, activeTab?.value, homeTeamIds.value.join(',')],
    ([on, mode, tab]) => {
      if (!on) return;
      if (!['family', 'coach'].includes(mode)) {
        clearHome();
        return;
      }
      if (tab === 'home') {
        void loadHome();
      }
    },
    { flush: 'post' }
  );

  function dispose() {
    reset();
  }

  if (typeof Vue.getCurrentInstance === 'function' ? Vue.getCurrentInstance() : true) {
    Vue.onUnmounted(dispose);
  }

  return {
    enabled: isEnabled,
    // Home (CAL-04)
    homeTeamIds,
    homeTeams,
    homeEvents,
    homeServerTime,
    homeLoading,
    homeLoaded,
    homeError,
    homeDenied,
    homeAuthRequired,
    loadHome,
    clearHome,
    // Team Hub (CAL-04)
    teamSelectedId,
    teamMeta,
    teamEvents,
    teamNextCursor,
    teamServerTime,
    teamLoading,
    teamLoadingMore,
    teamLoaded,
    teamError,
    teamNotice,
    teamDenied,
    teamAuthRequired,
    loadTeam,
    loadMoreTeam,
    clearTeam,
    // Team Settings (CAL-05)
    canManageSettings,
    settingsTeamId,
    settingsTeamMeta,
    settingsVersion,
    settingsBindingId,
    settingsDraftBindingId,
    settingsBindingChoices,
    settingsLastAttemptAt,
    settingsLastSuccessfulAt,
    settingsCooldownSeconds,
    settingsRetryAt,
    settingsServerTime,
    settingsLoading,
    settingsLoaded,
    settingsBusy,
    settingsRefreshBusy,
    settingsError,
    settingsNotice,
    settingsDenied,
    settingsAuthRequired,
    settingsDisconnectConfirm,
    cooldownRemainingSeconds,
    isRefreshCooldownActive,
    loadSettings,
    configureCalendar,
    refreshCalendar,
    clearSettings,
    // Lifecycle
    reset,
    dispose
  };
}
