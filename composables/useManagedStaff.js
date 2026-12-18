import { createManagedStaffService } from '../js/managedStaffService.js';

// Scoped Club Admin / Team Manager controller for Staff Roles (ADMIN-02) & Team Settings.
// Always derives allowed actions from server responses and clears state on scope/identity changes.
export function useManagedStaff({
  auth,
  managedRoster,
  service = createManagedStaffService({ auth }),
  onTeamUpdated = () => {}
} = {}) {
  const teams = Vue.ref([]);
  const members = Vue.ref([]);
  const nextCursor = Vue.ref(null);
  const loaded = Vue.ref(false);
  const loading = Vue.ref(false);
  const error = Vue.ref('');
  const denied = Vue.ref(false);
  const writeBusy = Vue.ref(false);
  const writeError = Vue.ref('');
  const writeNotice = Vue.ref('');
  const pendingChange = Vue.ref(null);

  const teamSettingsOpen = Vue.ref(false);
  const teamSettings = Vue.ref({ teamId: '', originalName: '', name: '', archive: false, reason: '' });
  const teamSettingsBusy = Vue.ref(false);
  const teamSettingsError = Vue.ref('');
  const teamSettingsNotice = Vue.ref('');

  let generation = 0;
  let readAbort = null;
  let writeAbort = null;

  const role = Vue.computed(() => managedRoster.role.value);
  const organizationId = Vue.computed(() => managedRoster.organizationId.value);
  const teamId = Vue.computed(() => managedRoster.teamId.value);
  const scopeReady = Vue.computed(() =>
    ['club_admin', 'manager'].includes(role.value) &&
    !!organizationId.value &&
    !auth.authError.value &&
    !managedRoster.denied.value &&
    (role.value === 'club_admin' || !!teamId.value)
  );

  function clear() {
    generation++;
    readAbort?.abort(); readAbort = null;
    writeAbort?.abort(); writeAbort = null;
    teams.value = [];
    members.value = [];
    nextCursor.value = null;
    loaded.value = false;
    loading.value = false;
    error.value = '';
    denied.value = false;
    writeBusy.value = false;
    writeError.value = '';
    writeNotice.value = '';
    pendingChange.value = null;
    teamSettingsOpen.value = false;
    teamSettings.value = { teamId: '', originalName: '', name: '', archive: false, reason: '' };
    teamSettingsBusy.value = false;
    teamSettingsError.value = '';
    teamSettingsNotice.value = '';
  }

  async function loadDirectory(append = false) {
    if (!scopeReady.value || loading.value || writeBusy.value || (append && !nextCursor.value)) return false;
    if (!append) {
      readAbort?.abort(); readAbort = null;
      teams.value = [];
      members.value = [];
      nextCursor.value = null;
      loaded.value = false;
      error.value = '';
      denied.value = false;
      pendingChange.value = null;
    }
    const identity = auth.captureIdentity();
    const rev = ++generation;
    const scoped = { role: role.value, organizationId: organizationId.value, teamId: teamId.value || null };
    const controller = new AbortController();
    readAbort = controller;
    const isCurrent = () =>
      rev === generation && readAbort === controller &&
      auth.isCurrentIdentity(identity) &&
      role.value === scoped.role &&
      organizationId.value === scoped.organizationId &&
      (teamId.value || null) === scoped.teamId;

    loading.value = true;
    error.value = '';
    try {
      const page = await service.listStaffDirectory({
        role: scoped.role,
        organizationId: scoped.organizationId,
        teamId: scoped.teamId,
        cursor: append ? nextCursor.value : null
      }, { signal: controller.signal });
      if (!isCurrent()) return false;
      const seen = new Set(members.value.map(m => m.id));
      if (append && page.members.some(m => seen.has(m.id))) {
        throw new Error('Staff directory changed; refresh before continuing.');
      }
      teams.value = page.teams;
      members.value = append ? [...members.value, ...page.members] : page.members;
      nextCursor.value = page.next_cursor;
      loaded.value = true;
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      teams.value = [];
      members.value = [];
      nextCursor.value = null;
      loaded.value = false;
      denied.value = cause.status === 401 || cause.status === 403;
      error.value = denied.value
        ? 'Staff directory access is unavailable for this scope. Refresh permissions.'
        : (cause.message || 'Could not load the authorized staff directory. Please retry.');
      return false;
    } finally {
      if (readAbort === controller) { loading.value = false; readAbort = null; }
    }
  }

  function prepareStaffChange({ member, team, targetRole, grant }) {
    if (loading.value || writeBusy.value || denied.value || !member || !team) return false;
    const existing = members.value.find(m => m.id === member.id);
    if (!existing) return false;
    const assignment = existing.assignments.find(a => a.team_id === team.id && a.role === targetRole);
    const expectedAction = grant ? 'grant' : 'revoke';
    if (!assignment || assignment.allowed_action !== expectedAction) return false;
    writeError.value = '';
    writeNotice.value = '';
    pendingChange.value = {
      targetUserId: existing.id,
      targetName: existing.name,
      teamId: team.id,
      teamName: team.name,
      targetRole,
      grant,
      reason: ''
    };
    return true;
  }

  function cancelStaffChange() {
    if (!writeBusy.value) {
      pendingChange.value = null;
      writeError.value = '';
    }
  }

  async function commitStaffChange() {
    const pending = pendingChange.value;
    if (!pending || !scopeReady.value || writeBusy.value || loading.value || denied.value) return false;
    const identity = auth.captureIdentity();
    const rev = ++generation;
    const scoped = { role: role.value, organizationId: organizationId.value, teamId: teamId.value || null };
    const controller = new AbortController();
    writeAbort = controller;
    const isCurrent = () =>
      rev === generation && writeAbort === controller &&
      auth.isCurrentIdentity(identity) &&
      role.value === scoped.role &&
      organizationId.value === scoped.organizationId &&
      (teamId.value || null) === scoped.teamId;

    writeBusy.value = true;
    writeError.value = '';
    writeNotice.value = '';
    try {
      await service.setStaffRole({
        role: scoped.role,
        organizationId: scoped.organizationId,
        teamId: pending.teamId,
        targetUserId: pending.targetUserId,
        targetRole: pending.targetRole,
        grant: pending.grant,
        reason: pending.reason
      }, { signal: controller.signal });
      if (!isCurrent()) return false;
      writeAbort = null;
      writeBusy.value = false;
      pendingChange.value = null;
      const roleLabel = pending.targetRole === 'manager' ? 'Team Manager' : 'Coach';
      const successText = pending.grant
        ? `${pending.targetName} assigned as ${roleLabel} for ${pending.teamName}.`
        : `${roleLabel} access revoked for ${pending.targetName} on ${pending.teamName}.`;
      const refreshed = await loadDirectory(false);
      if (auth.isCurrentIdentity(identity) && role.value === scoped.role &&
          organizationId.value === scoped.organizationId && (teamId.value || null) === scoped.teamId) {
        if (refreshed) writeNotice.value = successText;
        else writeError.value = 'Role change submitted, but the staff list could not be refreshed.';
      }
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        error.value = 'Staff delegation permission changed. Refresh account permissions.';
        return false;
      }
      writeError.value = cause.message || 'Staff role update could not be confirmed. Refresh before retrying.';
      if (cause.status === 409) pendingChange.value = null;
      return false;
    } finally {
      if (writeAbort === controller) { writeAbort = null; writeBusy.value = false; }
    }
  }

  function openTeamSettings(team) {
    if (!scopeReady.value || teamSettingsBusy.value || !team?.id) return false;
    const verified = managedRoster.teams.value.find(row => row.id === team.id);
    if (!verified) return false;
    teamSettingsError.value = '';
    teamSettingsNotice.value = '';
    teamSettings.value = {
      teamId: verified.id,
      originalName: verified.name || '',
      name: verified.name || '',
      archive: false,
      reason: ''
    };
    teamSettingsOpen.value = true;
    return true;
  }

  function cancelTeamSettings() {
    if (!teamSettingsBusy.value) {
      teamSettingsOpen.value = false;
      teamSettingsError.value = '';
    }
  }

  async function saveTeamSettings() {
    if (!teamSettingsOpen.value || !scopeReady.value || teamSettingsBusy.value) return false;
    const entry = { ...teamSettings.value };
    const identity = auth.captureIdentity();
    const rev = ++generation;
    const scoped = { role: role.value, organizationId: organizationId.value };
    const controller = new AbortController();
    writeAbort = controller;
    const isCurrent = () =>
      rev === generation && writeAbort === controller &&
      auth.isCurrentIdentity(identity) &&
      role.value === scoped.role &&
      organizationId.value === scoped.organizationId;

    teamSettingsBusy.value = true;
    teamSettingsError.value = '';
    teamSettingsNotice.value = '';
    try {
      await service.updateTeamSettings({
        role: scoped.role,
        organizationId: scoped.organizationId,
        teamId: entry.teamId,
        name: entry.name,
        archive: role.value === 'club_admin' ? Boolean(entry.archive) : false,
        reason: entry.reason
      }, { signal: controller.signal });
      if (!isCurrent()) return false;
      writeAbort = null;
      teamSettingsBusy.value = false;
      teamSettingsOpen.value = false;
      teamSettingsNotice.value = entry.archive
        ? `${entry.originalName || 'Team'} archived.`
        : `Team renamed to ${entry.name.trim()}.`;
      await onTeamUpdated({ archived: Boolean(entry.archive), teamId: entry.teamId });
      return true;
    } catch (cause) {
      if (!isCurrent() || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        error.value = 'Team settings permission changed. Refresh account permissions.';
        return false;
      }
      teamSettingsError.value = cause.message || 'Team update could not be confirmed. Refresh before retrying.';
      return false;
    } finally {
      if (writeAbort === controller) { writeAbort = null; teamSettingsBusy.value = false; }
    }
  }

  Vue.watch([role, organizationId, teamId], () => clear(), { flush: 'sync' });

  return {
    role, organizationId, teamId, scopeReady,
    teams, members, nextCursor, loaded, loading, error, denied,
    writeBusy, writeError, writeNotice, pendingChange,
    teamSettingsOpen, teamSettings, teamSettingsBusy, teamSettingsError, teamSettingsNotice,
    clear, loadDirectory, prepareStaffChange, cancelStaffChange, commitStaffChange,
    openTeamSettings, cancelTeamSettings, saveTeamSettings
  };
}
