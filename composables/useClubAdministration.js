import { supabaseClient } from '../js/config.js';
import { createClubAdministrationService, staffRecipientOrigin } from '../js/clubAdministrationService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CTRL_RE = /[\x00-\x1f\x7f]/;
const INVITE_STATUSES = new Set(['pending', 'accepted', 'expired', 'revoked', 'invalidated']);
const STAFF_ROLES = new Set(['coach', 'manager']);

const trim = value => typeof value === 'string' ? value.trim() : '';

export function validateCreateTeamResponse(data, expectedOrgId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 || typeof data.created !== 'boolean' ||
      !data.team || typeof data.team !== 'object' || !UUID.test(data.team.id || '') ||
      data.team.organization_id !== expectedOrgId || typeof data.team.name !== 'string' ||
      !data.team.name.trim() || data.team.status !== 'active') {
    throw Object.assign(new Error('Unexpected team creation response. Refresh teams before continuing.'), { status: 503 });
  }
  return {
    created: data.created,
    team: {
      id: data.team.id,
      organization_id: data.team.organization_id,
      name: data.team.name.trim(),
      slug: trim(data.team.slug),
      status: data.team.status
    }
  };
}

export function validateStaffInvitationList(data, expectedOrgId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.organization_id !== expectedOrgId || !Array.isArray(data.invitations) ||
      data.invitations.length > 50) {
    throw Object.assign(new Error('Unexpected staff invitation list response. Refresh before continuing.'), { status: 503 });
  }
  const seen = new Set();
  const invitations = data.invitations.map(row => {
    if (!row || !UUID.test(row.id || '') || seen.has(row.id) ||
        !Number.isSafeInteger(row.revision) || !INVITE_STATUSES.has(row.status) ||
        typeof row.email !== 'string' || !Array.isArray(row.assignments)) {
      throw Object.assign(new Error('Invalid invitation record received.'), { status: 503 });
    }
    seen.add(row.id);
    const assignments = row.assignments.map(a => {
      if (!a || !UUID.test(a.team_id || '') || !STAFF_ROLES.has(a.role)) {
        throw Object.assign(new Error('Invalid assignment in invitation list.'), { status: 503 });
      }
      return { team_id: a.team_id, name: trim(a.name) || 'Team', role: a.role };
    });
    return {
      id: row.id,
      revision: row.revision,
      created_at: trim(row.created_at),
      expires_at: trim(row.expires_at),
      email: trim(row.email),
      own_invitation: row.own_invitation === true,
      status: row.status,
      assignments
    };
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  return { invitations, nextCursor };
}

export function validateStaffInviteReceipt(data, mode, fallbackEmail = '') {
  if (!data || typeof data !== 'object' || !UUID.test(data.id || '') || !Number.isSafeInteger(data.revision)) {
    throw Object.assign(new Error('Unexpected invitation receipt. Refresh invitation history before retrying.'), { status: 503 });
  }
  if (mode === 'private') {
    const link = typeof data.privateLink === 'string' ? data.privateLink : '';
    const prefix = staffRecipientOrigin + '/#staff-invite=';
    if (!link.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(link.slice(prefix.length))) {
      throw Object.assign(new Error('Invalid private invitation link receipt.'), { status: 503 });
    }
    return {
      id: data.id,
      revision: data.revision,
      expires_at: trim(data.expires_at),
      email: trim(data.email) || trim(fallbackEmail),
      mode: 'private',
      delivery_status: '',
      privateLink: link
    };
  }
  if (!['accepted', 'failed'].includes(data.delivery_status)) {
    throw Object.assign(new Error('Unexpected email delivery status. Refresh invitation history to check status.'), { status: 503 });
  }
  return {
    id: data.id,
    revision: data.revision,
    expires_at: trim(data.expires_at),
    email: trim(data.email) || trim(fallbackEmail),
    mode: 'email',
    delivery_status: data.delivery_status,
    privateLink: ''
  };
}

function mapAdminError(cause, context) {
  const status = cause?.status || 503;
  if (status === 400) return context === 'createTeam'
    ? 'Check the team name (1–120 characters, no control characters) and reason (1–500 characters).'
    : 'Check the email address, selected team assignments, and reason.';
  if (status === 401 || status === 403) return 'Access unavailable for this scope. Refresh your account permissions.';
  if (status === 409) {
    if (context === 'createTeam') return 'An active team with this name already exists in this club (names are matched case-insensitively). Adjust the team name and try again.';
    if (context === 'invite') return 'A pending invitation or conflicting assignment already exists. Refresh invitation history to review before issuing another.';
    return 'This invitation changed or was updated elsewhere. Refresh invitation history before continuing.';
  }
  if (status === 410) return 'This invitation has expired or is no longer valid. Issue a fresh invitation instead.';
  if (status === 429) return 'Invitation rate limit reached (max 20/hour, 60 seconds between replacements, max revision 5). Please wait before trying again.';
  return cause?.message || 'Request could not be confirmed. Refresh before retrying.';
}

// Focused SDL-004 composable for Create Team, Invite Staff, and Staff Invitation History.
// Reuses js/clubAdministrationService.js without duplicating backend transport.
export function useClubAdministration({
  auth,
  managedRoster,
  client = supabaseClient,
  service: injectedService = null,
  createRequestId = () => globalThis.crypto?.randomUUID?.(),
  onTeamCreated = async () => true
} = {}) {
  let generation = 0;
  let disposed = false;

  const role = Vue.computed(() => managedRoster.role.value);
  const organizationId = Vue.computed(() => managedRoster.organizationId.value);
  const teamId = Vue.computed(() => managedRoster.teamId.value);

  // Brief rule: If the user is also a Club Admin in this club, route invitation administration
  // to their Club Admin workspace rather than exposing admin authority inside Manager mode.
  const managerAlsoClubAdmin = Vue.computed(() =>
    role.value === 'manager' &&
    !!organizationId.value &&
    (auth.accountContext.value?.organizations || []).some(
      org => org.id === organizationId.value && org.roles.includes('club_admin')
    )
  );

  const canCreateTeam = Vue.computed(() =>
    role.value === 'club_admin' &&
    !!organizationId.value &&
    !auth.authError.value &&
    !managedRoster.denied.value
  );

  const inviteEligibleTeams = Vue.computed(() => {
    if (!['club_admin', 'manager'].includes(role.value) || !organizationId.value || auth.authError.value || managedRoster.denied.value) return [];
    if (managerAlsoClubAdmin.value) return [];
    return managedRoster.teams.value || [];
  });

  const allowedInviteRoles = Vue.computed(() =>
    role.value === 'club_admin' ? ['coach', 'manager'] : role.value === 'manager' && !managerAlsoClubAdmin.value ? ['coach'] : []
  );

  const inviteListReadyScope = Vue.computed(() => {
    if (!['club_admin', 'manager'].includes(role.value) || !organizationId.value || auth.authError.value || managedRoster.denied.value) return false;
    if (managerAlsoClubAdmin.value) return false;
    if (role.value === 'manager' && !teamId.value) return false;
    return true;
  });

  const captureScope = () => {
    const identity = auth.captureIdentity();
    if (disposed || !identity?.userId || !['club_admin', 'manager'].includes(role.value) || !organizationId.value) return null;
    return {
      identity,
      generation,
      role: role.value,
      organizationId: organizationId.value,
      teamId: teamId.value || ''
    };
  };

  const isCurrentScope = scope =>
    !disposed &&
    !!scope &&
    scope.generation === generation &&
    auth.isCurrentIdentity(scope.identity) &&
    role.value === scope.role &&
    organizationId.value === scope.organizationId &&
    (teamId.value || '') === scope.teamId;

  const service = injectedService || createClubAdministrationService({ client, captureScope, isCurrentScope });

  // --- Create Team state ---
  const createTeamOpen = Vue.ref(false);
  const createTeamForm = Vue.ref({ name: '', reason: '' });
  const createTeamBusy = Vue.ref(false);
  const createTeamError = Vue.ref('');
  const createTeamNotice = Vue.ref('');
  const createdTeam = Vue.ref(null);
  let createTeamRequestKey = '';
  let createTeamRequestId = '';

  // --- Invite Staff state ---
  const inviteOpen = Vue.ref(false);
  const inviteConfirming = Vue.ref(false);
  const inviteForm = Vue.ref({ email: '', assignments: [], mode: 'email', reason: '' });
  const inviteBusy = Vue.ref(false);
  const inviteError = Vue.ref('');
  const inviteNotice = Vue.ref('');
  const inviteUncertain = Vue.ref(false);
  const issuedReceipt = Vue.ref(null);
  let inviteRequestKey = '';
  let inviteRequestId = '';

  // --- Staff Invitation History + Replace/Revoke state ---
  const invitations = Vue.ref([]);
  const nextCursor = Vue.ref(null);
  const listLoaded = Vue.ref(false);
  const listLoading = Vue.ref(false);
  const listError = Vue.ref('');
  const denied = Vue.ref(false);
  const pendingAction = Vue.ref(null); // { kind: 'replace'|'revoke', row, mode: 'email'|'private', reason: '' }
  const actionBusy = Vue.ref(false);
  const actionError = Vue.ref('');
  const actionNotice = Vue.ref('');

  function clearReceipt() {
    issuedReceipt.value = null;
  }

  function clearCreateTeam({ keepCreated = false } = {}) {
    createTeamOpen.value = false;
    createTeamForm.value = { name: '', reason: '' };
    createTeamBusy.value = false;
    createTeamError.value = '';
    createTeamRequestKey = '';
    createTeamRequestId = '';
    if (!keepCreated) {
      createTeamNotice.value = '';
      createdTeam.value = null;
    }
  }

  function clearInvites() {
    inviteOpen.value = false;
    inviteConfirming.value = false;
    inviteForm.value = { email: '', assignments: [], mode: 'email', reason: '' };
    inviteBusy.value = false;
    inviteError.value = '';
    inviteNotice.value = '';
    inviteUncertain.value = false;
    inviteRequestKey = '';
    inviteRequestId = '';
    clearReceipt();
    invitations.value = [];
    nextCursor.value = null;
    listLoaded.value = false;
    listLoading.value = false;
    listError.value = '';
    denied.value = false;
    pendingAction.value = null;
    actionBusy.value = false;
    actionError.value = '';
    actionNotice.value = '';
  }

  function clear({ preserveCreatedTeam = false } = {}) {
    generation++;
    clearCreateTeam({ keepCreated: preserveCreatedTeam });
    clearInvites();
  }

  // --- Create Team Actions ---
  function openCreateTeam() {
    if (!canCreateTeam.value || createTeamBusy.value) return false;
    createTeamError.value = '';
    createTeamNotice.value = '';
    createdTeam.value = null;
    createTeamForm.value = { name: '', reason: '' };
    createTeamRequestKey = '';
    createTeamRequestId = '';
    createTeamOpen.value = true;
    return true;
  }

  function cancelCreateTeam() {
    if (!createTeamBusy.value) {
      createTeamOpen.value = false;
      createTeamError.value = '';
      createTeamRequestKey = '';
      createTeamRequestId = '';
    }
  }

  async function submitCreateTeam() {
    if (!createTeamOpen.value || !canCreateTeam.value || createTeamBusy.value) return false;
    const name = trim(createTeamForm.value.name);
    const reason = trim(createTeamForm.value.reason);
    if (name.length < 1 || name.length > 120 || CTRL_RE.test(name)) {
      createTeamError.value = 'Enter a valid team name of 1 to 120 characters without control characters.';
      return false;
    }
    if (reason.length < 1 || reason.length > 500) {
      createTeamError.value = 'Enter a reason of 1 to 500 characters.';
      return false;
    }
    const orgId = organizationId.value;
    const payloadKey = `${orgId}\n${name}\n${reason}`;
    if (payloadKey !== createTeamRequestKey || !UUID.test(createTeamRequestId)) {
      const freshId = createRequestId();
      if (!UUID.test(freshId || '')) {
        createTeamError.value = 'This browser cannot safely generate a request key.';
        return false;
      }
      createTeamRequestKey = payloadKey;
      createTeamRequestId = freshId;
    }

    const scope = captureScope();
    if (!scope) return false;
    createTeamBusy.value = true;
    createTeamError.value = '';
    createTeamNotice.value = '';
    try {
      const raw = await service.createTeam({
        organizationId: orgId,
        name,
        requestId: createTeamRequestId,
        reason
      });
      if (!isCurrentScope(scope)) return false;
      const receipt = validateCreateTeamResponse(raw, orgId);
      createTeamBusy.value = false;
      createTeamOpen.value = false;
      createTeamForm.value = { name: '', reason: '' };
      createTeamRequestKey = '';
      createTeamRequestId = '';
      const banner = {
        ...receipt.team,
        replayed: !receipt.created,
        reconcileFailed: false
      };
      createdTeam.value = banner;
      createTeamNotice.value = receipt.created
        ? `Team "${receipt.team.name}" created. Creation grants no staff roles yet.`
        : `Team "${receipt.team.name}" was already created for this request.`;

      let reconciled = true;
      try {
        const ok = await onTeamCreated({ organizationId: orgId, team: receipt.team, replayed: !receipt.created });
        if (ok === false) reconciled = false;
      } catch {
        reconciled = false;
      }
      if (auth.authUser.value?.id && auth.authUser.value.id === scope.identity.userId && role.value === 'club_admin' && organizationId.value === orgId) {
        createdTeam.value = { ...banner, reconcileFailed: !reconciled };
        createTeamNotice.value = receipt.created
          ? `Team "${receipt.team.name}" created. Creation grants no staff roles yet.`
          : `Team "${receipt.team.name}" was already created for this request.`;
        if (!reconciled) {
          createTeamError.value = `Team "${receipt.team.name}" was created, but refreshing the workspace failed. Click Refresh teams below without creating it again.`;
        }
      }
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        createTeamError.value = mapAdminError(cause, 'createTeam');
        return false;
      }
      // Preserve form & requestId on uncertain (503) errors for deliberate retry; reset requestId on 409 so edited name gets a new key.
      if (cause.status === 409) {
        createTeamRequestKey = '';
        createTeamRequestId = '';
      }
      createTeamError.value = mapAdminError(cause, 'createTeam');
      return false;
    } finally {
      createTeamBusy.value = false;
    }
  }

  // --- Invite Staff Actions ---
  function openInviteForm(preselectTeamId = '') {
    if (!inviteEligibleTeams.value.length || !allowedInviteRoles.value.length || inviteBusy.value) return false;
    inviteError.value = '';
    inviteNotice.value = '';
    inviteConfirming.value = false;
    inviteRequestKey = '';
    inviteRequestId = '';
    const defaultTeam = inviteEligibleTeams.value.some(t => t.id === preselectTeamId)
      ? preselectTeamId
      : (teamId.value && inviteEligibleTeams.value.some(t => t.id === teamId.value)
        ? teamId.value
        : (inviteEligibleTeams.value.length === 1 ? inviteEligibleTeams.value[0].id : ''));
    inviteForm.value = {
      email: '',
      assignments: defaultTeam ? [{ team_id: defaultTeam, role: 'coach' }] : [],
      mode: 'email',
      reason: ''
    };
    inviteOpen.value = true;
    return true;
  }

  function cancelInviteForm() {
    if (!inviteBusy.value) {
      inviteOpen.value = false;
      inviteConfirming.value = false;
      inviteError.value = '';
      inviteRequestKey = '';
      inviteRequestId = '';
    }
  }

  function toggleInviteAssignment(targetTeamId, targetRole) {
    if (inviteBusy.value || inviteConfirming.value) return;
    if (!allowedInviteRoles.value.includes(targetRole)) return;
    if (!inviteEligibleTeams.value.some(t => t.id === targetTeamId)) return;
    const current = inviteForm.value.assignments || [];
    const idx = current.findIndex(a => a.team_id === targetTeamId && a.role === targetRole);
    if (idx >= 0) {
      inviteForm.value.assignments = current.filter((_, i) => i !== idx);
    } else if (current.length < 10) {
      inviteForm.value.assignments = [...current, { team_id: targetTeamId, role: targetRole }];
    }
    inviteError.value = '';
  }

  function hasInviteAssignment(targetTeamId, targetRole) {
    return (inviteForm.value.assignments || []).some(a => a.team_id === targetTeamId && a.role === targetRole);
  }

  function validateInviteDraft() {
    const email = trim(inviteForm.value.email).toLowerCase();
    const reason = trim(inviteForm.value.reason);
    const mode = inviteForm.value.mode;
    const rawAssignments = inviteForm.value.assignments || [];
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      return { error: 'Enter a valid recipient email address (up to 254 characters).' };
    }
    const actorEmail = trim(auth.authUser.value?.email).toLowerCase();
    if (actorEmail && email === actorEmail) {
      return { error: 'You cannot send a staff invitation to your own email address.' };
    }
    if (!['email', 'private'].includes(mode)) {
      return { error: 'Choose Email or Private link delivery.' };
    }
    if (reason.length < 1 || reason.length > 500) {
      return { error: 'Enter a reason of 1 to 500 characters.' };
    }
    const seen = new Set();
    const assignments = [];
    for (const pair of rawAssignments) {
      if (!pair || !inviteEligibleTeams.value.some(t => t.id === pair.team_id) || !allowedInviteRoles.value.includes(pair.role)) {
        return { error: 'One or more selected team roles are not permitted in this workspace.' };
      }
      const key = `${pair.team_id}:${pair.role}`;
      if (seen.has(key)) return { error: 'Remove duplicate team-role selections.' };
      seen.add(key);
      assignments.push({ team_id: pair.team_id, role: pair.role });
    }
    if (assignments.length < 1 || assignments.length > 10) {
      return { error: 'Select between 1 and 10 team-role assignments.' };
    }
    return { email, mode, reason, assignments };
  }

  function reviewInvite() {
    if (!inviteOpen.value || inviteBusy.value || inviteUncertain.value) return false;
    const check = validateInviteDraft();
    if (check.error) {
      inviteError.value = check.error;
      return false;
    }
    inviteError.value = '';
    inviteConfirming.value = true;
    return true;
  }

  async function confirmInvite() {
    if (!inviteOpen.value || !inviteConfirming.value || inviteBusy.value || inviteUncertain.value) return false;
    const check = validateInviteDraft();
    if (check.error) {
      inviteError.value = check.error;
      inviteConfirming.value = false;
      return false;
    }
    const orgId = organizationId.value;
    const canonicalAssignments = [...check.assignments].sort((a, b) => `${a.team_id}:${a.role}`.localeCompare(`${b.team_id}:${b.role}`));
    const payloadKey = JSON.stringify([orgId, check.mode, check.email, canonicalAssignments, check.reason]);
    if (payloadKey !== inviteRequestKey || !UUID.test(inviteRequestId)) {
      const freshId = createRequestId();
      if (!UUID.test(freshId || '')) {
        inviteError.value = 'This browser cannot safely generate a request key.';
        return false;
      }
      inviteRequestKey = payloadKey;
      inviteRequestId = freshId;
    }

    const scope = captureScope();
    if (!scope) return false;
    inviteBusy.value = true;
    inviteError.value = '';
    inviteNotice.value = '';
    clearReceipt();
    try {
      const raw = await service.invite({
        mode: check.mode,
        organizationId: orgId,
        email: check.email,
        assignments: canonicalAssignments,
        requestId: inviteRequestId,
        reason: check.reason
      });
      if (!isCurrentScope(scope)) return false;
      const receipt = validateStaffInviteReceipt(raw, check.mode, check.email);
      inviteBusy.value = false;
      inviteOpen.value = false;
      inviteConfirming.value = false;
      inviteForm.value = { email: '', assignments: [], mode: 'email', reason: '' };
      inviteRequestKey = '';
      inviteRequestId = '';
      issuedReceipt.value = receipt;
      if (receipt.mode === 'private') {
        inviteNotice.value = `Private staff invitation link created for ${receipt.email}. Copy it now — it is kept in memory only.`;
      } else if (receipt.delivery_status === 'accepted') {
        inviteNotice.value = `Invitation email accepted for delivery to ${receipt.email}. Inbox delivery is confirmed separately in the mailbox.`;
      } else {
        inviteNotice.value = `Invitation for ${receipt.email} was created and may still be pending, but email delivery failed. Use Replace in invitation history to retry by email or private link.`;
      }
      if (inviteListReadyScope.value) void loadInvitations(false, { keepReceipt: true });
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        inviteError.value = mapAdminError(cause, 'invite');
        return false;
      }
      if (!cause.status || cause.status >= 500) {
        inviteUncertain.value = true;
      } else if (cause.status === 409) {
        inviteRequestKey = '';
        inviteRequestId = '';
        inviteConfirming.value = false;
      }
      inviteError.value = mapAdminError(cause, 'invite');
      return false;
    } finally {
      inviteBusy.value = false;
    }
  }

  // --- Staff Invitation List, Replace & Revoke ---
  async function loadInvitations(append = false, { keepReceipt = false } = {}) {
    if (!inviteListReadyScope.value || listLoading.value || (append && !nextCursor.value)) return false;
    if (!append) {
      invitations.value = [];
      nextCursor.value = null;
      listLoaded.value = false;
      listError.value = '';
      pendingAction.value = null;
      if (!keepReceipt) clearReceipt();
    }
    const scope = captureScope();
    if (!scope) return false;
    listLoading.value = true;
    listError.value = '';
    try {
      const raw = await service.list({
        organizationId: scope.organizationId,
        teamId: scope.role === 'manager' ? scope.teamId : (scope.teamId || null),
        cursor: append ? nextCursor.value : null,
        limit: 25
      });
      if (!isCurrentScope(scope)) return false;
      const page = validateStaffInvitationList(raw, scope.organizationId);
      const seen = new Set(invitations.value.map(item => item.id));
      if (append && page.invitations.some(item => seen.has(item.id))) {
        throw Object.assign(new Error('Invitation list changed; refresh before continuing.'), { status: 409 });
      }
      invitations.value = append ? [...invitations.value, ...page.invitations] : page.invitations;
      nextCursor.value = page.nextCursor;
      listLoaded.value = true;
      inviteUncertain.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        listError.value = mapAdminError(cause, 'list');
        return false;
      }
      listError.value = mapAdminError(cause, 'list');
      return false;
    } finally {
      listLoading.value = false;
    }
  }

  function canReplaceInvitation(row) {
    return !!row && row.status === 'pending' && row.own_invitation === true && row.revision < 5;
  }

  function canRevokeInvitation(row) {
    if (!row || row.status !== 'pending') return false;
    if (role.value === 'club_admin') return true;
    return role.value === 'manager' && !managerAlsoClubAdmin.value && row.own_invitation === true;
  }

  function startInvitationAction(kind, row) {
    if (actionBusy.value || inviteUncertain.value || !listLoaded.value) return false;
    const current = invitations.value.find(item => item.id === row?.id && item.revision === row?.revision);
    if (!current) return false;
    if (kind === 'replace' && !canReplaceInvitation(current)) return false;
    if (kind === 'revoke' && !canRevokeInvitation(current)) return false;
    actionError.value = '';
    actionNotice.value = '';
    pendingAction.value = { kind, row: current, mode: 'email', reason: '' };
    return true;
  }

  function cancelInvitationAction() {
    if (!actionBusy.value) {
      pendingAction.value = null;
      actionError.value = '';
    }
  }

  async function commitInvitationAction() {
    const pending = pendingAction.value;
    if (!pending || actionBusy.value || inviteUncertain.value || !listLoaded.value) return false;
    const reason = trim(pending.reason);
    if (reason.length < 1 || reason.length > 500) {
      actionError.value = 'Enter a reason of 1 to 500 characters.';
      return false;
    }
    const scope = captureScope();
    if (!scope) return false;
    actionBusy.value = true;
    actionError.value = '';
    actionNotice.value = '';
    clearReceipt();
    try {
      if (pending.kind === 'replace') {
        const raw = await service.replace({
          mode: pending.mode,
          id: pending.row.id,
          revision: pending.row.revision,
          reason
        });
        if (!isCurrentScope(scope)) return false;
        const receipt = validateStaffInviteReceipt(raw, pending.mode, pending.row.email);
        actionBusy.value = false;
        pendingAction.value = null;
        issuedReceipt.value = receipt;
        if (receipt.mode === 'private') {
          actionNotice.value = `Replaced invitation link for ${receipt.email} (revision ${receipt.revision}). Previous link is now invalid.`;
        } else if (receipt.delivery_status === 'accepted') {
          actionNotice.value = `Replacement invitation email accepted for ${receipt.email} (revision ${receipt.revision}). Previous link is now invalid.`;
        } else {
          actionNotice.value = `Invitation replaced (revision ${receipt.revision}), but email delivery failed. Wait 60 seconds and use Replace again, or choose Private link.`;
        }
        void loadInvitations(false, { keepReceipt: true });
        return true;
      }
      if (pending.kind === 'revoke') {
        await service.revoke({
          id: pending.row.id,
          revision: pending.row.revision,
          reason
        });
        if (!isCurrentScope(scope)) return false;
        actionBusy.value = false;
        pendingAction.value = null;
        actionNotice.value = `Invitation for ${pending.row.email} revoked. Any already-accepted roles remain managed in Staff & roles.`;
        void loadInvitations(false);
        return true;
      }
      return false;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        clear();
        denied.value = true;
        actionError.value = mapAdminError(cause, pending.kind);
        return false;
      }
      if (!cause.status || cause.status >= 500) {
        inviteUncertain.value = true;
      } else if (cause.status === 409 || cause.status === 410) {
        pendingAction.value = null;
        void loadInvitations(false);
      }
      actionError.value = mapAdminError(cause, pending.kind);
      return false;
    } finally {
      actionBusy.value = false;
    }
  }

  Vue.watch([role, organizationId, teamId], () => clear(), { flush: 'sync' });
  Vue.onUnmounted(() => { disposed = true; clear(); });

  return {
    role, organizationId, teamId,
    managerAlsoClubAdmin, canCreateTeam, inviteEligibleTeams, allowedInviteRoles, inviteListReadyScope,
    createTeamOpen, createTeamForm, createTeamBusy, createTeamError, createTeamNotice, createdTeam,
    openCreateTeam, cancelCreateTeam, submitCreateTeam,
    inviteOpen, inviteConfirming, inviteForm, inviteBusy, inviteError, inviteNotice, inviteUncertain, issuedReceipt,
    openInviteForm, cancelInviteForm, toggleInviteAssignment, hasInviteAssignment, reviewInvite, confirmInvite, clearReceipt,
    invitations, nextCursor, listLoaded, listLoading, listError, denied,
    pendingAction, actionBusy, actionError, actionNotice,
    loadInvitations, canReplaceInvitation, canRevokeInvitation,
    startInvitationAction, cancelInvitationAction, commitInvitationAction,
    clear
  };
}
