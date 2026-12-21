// SDL-UX-003 PA-04: Isolated Platform Administration composable.
// Never attach platform results, invitations, or MFA secrets to ordinary roster/family stores.
import { supabaseClient } from '../js/config.js';
import { staffRecipientOrigin } from '../js/clubAdministrationService.js';
import { createPlatformAdministrationService } from '../js/platformAdministrationService.js';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CTRL_RE = /[\x00-\x1f\x7f]/;
const DECIMAL_RE = /^\d+$/;
const TOTP_CODE_RE = /^\d{6}$/;

const ONBOARDING_STATES = new Set(['appointed', 'pending', 'needs_admin', 'review', 'inactive']);
const ADMIN_ACTIONS = new Set(['grant', 'revoke', 'review', 'none']);
const INVITE_STATUSES = new Set(['pending', 'accepted', 'expired', 'revoked', 'invalidated']);
const SECTIONS = new Set(['overview', 'clubs', 'accounts', 'activity']);

const trim = value => (typeof value === 'string' ? value.trim() : '');
const isNonNegInt = value => Number.isSafeInteger(value) && value >= 0;

function unexpected(message = 'Platform response could not be verified. Refresh before continuing.') {
  return Object.assign(new Error(message), { status: 503 });
}

export function toSafeQrImageSrc(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/<script|on[a-z]+\s*=|javascript:/i.test(trimmed)) return '';
  if (trimmed.startsWith('data:image/svg+xml')) return trimmed;
  if (trimmed.startsWith('<svg')) {
    return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(trimmed);
  }
  return '';
}

export function validateOverview(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 || data.scope !== 'platform' ||
      !isNonNegInt(data.active_clubs) || !isNonNegInt(data.active_teams) ||
      !isNonNegInt(data.players) || !isNonNegInt(data.accounts) ||
      !isNonNegInt(data.clubs_without_admin)) {
    throw unexpected();
  }
  return {
    scope: 'platform',
    as_of: trim(data.as_of),
    active_clubs: data.active_clubs,
    active_teams: data.active_teams,
    players: data.players,
    accounts: data.accounts,
    clubs_without_admin: data.clubs_without_admin
  };
}

export function validateClubSummary(row) {
  if (!row || typeof row !== 'object' || !UUID.test(row.id || '') ||
      typeof row.name !== 'string' || !row.name.trim() ||
      typeof row.slug !== 'string' || typeof row.status !== 'string' ||
      !isNonNegInt(row.active_teams) || !isNonNegInt(row.players) ||
      !isNonNegInt(row.staff) || !isNonNegInt(row.administrators) ||
      !ONBOARDING_STATES.has(row.onboarding)) {
    throw unexpected();
  }
  return {
    id: row.id,
    name: row.name.trim(),
    slug: trim(row.slug),
    status: row.status,
    active_teams: row.active_teams,
    players: row.players,
    staff: row.staff,
    administrators: row.administrators,
    onboarding: row.onboarding
  };
}

export function validateClubList(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const seen = new Set();
  const items = data.items.map(row => {
    const valid = validateClubSummary(row);
    if (seen.has(valid.id)) throw unexpected();
    seen.add(valid.id);
    return valid;
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  if (data.next_cursor != null && nextCursor === null) throw unexpected();
  return { items, nextCursor };
}

export function validateClubDetail(data, expectedOrgId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 || !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const club = validateClubSummary(data.club);
  if (club.id !== expectedOrgId) throw unexpected();
  const seen = new Set();
  const items = data.items.map(row => {
    if (!row || !UUID.test(row.id || '') || seen.has(row.id) ||
        typeof row.membership_status !== 'string' || typeof row.active !== 'boolean') {
      throw unexpected();
    }
    seen.add(row.id);
    return {
      id: row.id,
      display_name: trim(row.display_name) || 'Unnamed account',
      membership_status: row.membership_status,
      active: row.active
    };
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  if (data.next_cursor != null && nextCursor === null) throw unexpected();
  return { club, items, nextCursor };
}

export function validateAccountList(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const seen = new Set();
  const items = data.items.map(row => {
    if (!row || !UUID.test(row.id || '') || seen.has(row.id) ||
        typeof row.profile_status !== 'string' || typeof row.active !== 'boolean' ||
        !ADMIN_ACTIONS.has(row.admin_action)) {
      throw unexpected();
    }
    seen.add(row.id);
    return {
      id: row.id,
      display_name: trim(row.display_name) || 'Unnamed account',
      profile_status: row.profile_status,
      active: row.active,
      admin_action: row.admin_action
    };
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  if (data.next_cursor != null && nextCursor === null) throw unexpected();
  return { items, nextCursor };
}

export function validateRoleList(data, expectedUserId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.user_id !== expectedUserId || !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const seen = new Set();
  const items = data.items.map(row => {
    if (!row || typeof row.id !== 'string' || !row.id || seen.has(row.id) ||
        typeof row.role !== 'string' || !row.role ||
        typeof row.status !== 'string' || typeof row.active !== 'boolean') {
      throw unexpected();
    }
    seen.add(row.id);
    return {
      id: row.id,
      role: row.role,
      organization_id: row.organization_id && UUID.test(row.organization_id) ? row.organization_id : null,
      club: row.club == null ? null : trim(row.club),
      team_id: row.team_id && UUID.test(row.team_id) ? row.team_id : null,
      team: row.team == null ? null : trim(row.team),
      status: row.status,
      active: row.active
    };
  });
  const nextCursor = data.next_cursor == null ? null : (typeof data.next_cursor === 'string' && data.next_cursor.length > 0 ? data.next_cursor : null);
  if (data.next_cursor != null && nextCursor === null) throw unexpected();
  return { user_id: data.user_id, items, nextCursor };
}

export function validateInvitationList(data, expectedOrgId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.organization_id !== expectedOrgId || !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const seen = new Set();
  const items = data.items.map(row => {
    if (!row || !UUID.test(row.id || '') || seen.has(row.id) ||
        !Number.isSafeInteger(row.revision) || !INVITE_STATUSES.has(row.status) ||
        (row.email !== null && typeof row.email !== 'string')) {
      throw unexpected();
    }
    seen.add(row.id);
    return {
      id: row.id,
      revision: row.revision,
      created_at: trim(row.created_at),
      expires_at: trim(row.expires_at),
      own_invitation: row.own_invitation === true,
      email: row.email === null ? null : trim(row.email),
      status: row.status
    };
  });
  const nextCursor = data.next_cursor == null ? null : (UUID.test(data.next_cursor) ? data.next_cursor : null);
  if (data.next_cursor != null && nextCursor === null) throw unexpected();
  return { organization_id: data.organization_id, items, nextCursor };
}

export function validateActivityList(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      !Array.isArray(data.items) || data.items.length > 50) {
    throw unexpected();
  }
  const seen = new Set();
  const items = data.items.map(row => {
    const id = row?.id == null ? '' : String(row.id);
    if (!DECIMAL_RE.test(id) || seen.has(id) || typeof row.action !== 'string' || !row.action) {
      throw unexpected();
    }
    seen.add(id);
    return {
      id,
      occurred_at: trim(row.occurred_at),
      action: row.action,
      actor: row.actor == null ? null : trim(String(row.actor)),
      organization_id: row.organization_id == null ? null : trim(String(row.organization_id)),
      target_id: row.target_id == null ? null : trim(String(row.target_id))
    };
  });
  const nextCursor = data.next_cursor == null ? null : String(data.next_cursor);
  if (nextCursor !== null && !DECIMAL_RE.test(nextCursor)) throw unexpected();
  return { items, nextCursor };
}

export function validateCreateClubResponse(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      typeof data.created !== 'boolean' || !data.club || !UUID.test(data.club.id || '') ||
      typeof data.club.name !== 'string' || !data.club.name.trim() || data.club.status !== 'active') {
    throw unexpected('Unexpected club creation response. Refresh Clubs before retrying.');
  }
  return {
    created: data.created,
    club: {
      id: data.club.id,
      name: data.club.name.trim(),
      slug: trim(data.club.slug),
      status: data.club.status
    }
  };
}

export function validateSetAdminResponse(data, expectedOrgId, expectedUserId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.organization_id !== expectedOrgId || data.user_id !== expectedUserId ||
      !['active', 'revoked'].includes(data.status)) {
    throw unexpected('Unexpected administrator update response. Refresh before continuing.');
  }
  return {
    organization_id: data.organization_id,
    user_id: data.user_id,
    status: data.status
  };
}

export function validateClubAdminInviteReceipt(data, mode, fallbackEmail = '') {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      !UUID.test(data.id || '') || !Number.isSafeInteger(data.revision)) {
    throw unexpected('Unexpected invitation receipt. Refresh invitation history before retrying.');
  }
  if (mode === 'private') {
    const link = typeof data.privateLink === 'string' ? data.privateLink : '';
    const prefix = staffRecipientOrigin + '/#club-admin-invite=';
    if (!link.startsWith(prefix) || !/^[a-f0-9]{64}$/.test(link.slice(prefix.length))) {
      throw unexpected('Invalid private Club Admin invitation link receipt.');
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
    throw unexpected('Unexpected email delivery status. Refresh invitation history to check status.');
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

export function validateRevokeResponse(data, expectedId) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 ||
      data.id !== expectedId || !Number.isSafeInteger(data.revision) || data.status !== 'revoked') {
    throw unexpected('Unexpected revocation response. Refresh invitation history before continuing.');
  }
  return { id: data.id, revision: data.revision, status: data.status };
}

export function mapPlatformError(cause, context = 'read') {
  const status = cause?.status || 503;
  if (status === 400) {
    if (context === 'createClub') return 'Check the club name (1–120 characters, no control characters) and reason (1–500 characters).';
    if (context === 'invite' || context === 'replace') return 'Check the recipient email address (max 254 characters) and reason (1–500 characters).';
    if (context === 'setAdmin') return 'Check the selected verified account, club, and reason (1–500 characters).';
    return 'Check your search or filter input and try again.';
  }
  if (status === 401) return 'Your session needs to be verified again. Sign in and retry.';
  if (status === 403) {
    if (['createClub', 'setAdmin', 'invite', 'replace', 'revoke', 'exactEmail'].includes(context)) {
      return 'Sensitive platform actions require an active Platform Admin grant with two-factor verification (AAL2). Reload permissions or complete TOTP verification.';
    }
    return 'Platform Administration access is unavailable for this account or scope. Reload account permissions to verify.';
  }
  if (status === 409) {
    if (context === 'createClub') return 'An active club with this name already exists (names are matched case-insensitively with whitespace normalized). Adjust the name and try again.';
    if (context === 'setAdmin') return 'This account cannot be updated for this club (self-change, suspended target, revoked pair, or dormant conflict). Refresh club details and roles to review.';
    if (context === 'invite') return 'A pending invitation, existing administrator, or conflicting request already exists for this club. Refresh club details and invitations before retrying.';
    return 'This record changed elsewhere. Refresh to review current state before trying again.';
  }
  if (status === 410) return 'This invitation has expired or is no longer valid. Issue a fresh first-administrator invitation instead.';
  if (status === 429) return 'Rate limit or 60-second replacement cooldown reached (max 20 invitations/hour, max revision 5). Wait before trying again.';
  if (context === 'read') {
    return 'Platform Administration backend endpoints could not be reached. If PA-02/PA-03 staging migrations are pending deployment, this workspace will activate once deployed.';
  }
  return 'Outcome could not be confirmed due to a network or server error. Refresh durable state before retrying.';
}

export function usePlatformAdministration({
  auth,
  mode,
  client = supabaseClient,
  service: injectedService = null,
  createRequestId = () => globalThis.crypto?.randomUUID?.(),
  onReloadContext = async () => true
} = {}) {
  let generation = 0;
  let disposed = false;

  const activeSection = Vue.ref('overview');
  const selectedClubId = Vue.ref('');
  const selectedAccountId = Vue.ref('');

  // Per-channel request generations so overlapping refreshes discard stale responses cleanly.
  const channelGen = {
    overview: 0,
    clubs: 0,
    clubDetail: 0,
    invitations: 0,
    accounts: 0,
    roles: 0,
    activity: 0,
    mfa: 0
  };

  const canView = Vue.computed(() =>
    mode.value === 'platform' &&
    auth.isPlatformAdmin.value === true &&
    !auth.authError.value
  );

  // --- MFA / Step-Up (Supabase TOTP) state ---
  const aalCurrent = Vue.ref('');
  const aalNext = Vue.ref('');
  const mfaChecked = Vue.ref(false);
  const mfaUnavailable = Vue.ref(false);
  const mfaFactors = Vue.ref([]);
  const mfaSelectedFactorId = Vue.ref('');
  const mfaStepUpOpen = Vue.ref(false);
  const mfaEnrollOpen = Vue.ref(false);
  const mfaFriendlyName = Vue.ref('Sideline Diary Platform Admin');
  const mfaEnrollFactorId = Vue.ref('');
  const mfaEnrollQrSrc = Vue.ref('');
  const mfaEnrollSecret = Vue.ref('');
  const mfaCode = Vue.ref('');
  const mfaBusy = Vue.ref(false);
  const mfaError = Vue.ref('');
  const mfaNotice = Vue.ref('');

  // Effective write readiness reflects server-reported platform.sensitive_write AND AAL2 status.
  // Server still enforces active grant + AAL2 on every sensitive call.
  const canSensitiveWrite = Vue.computed(() =>
    canView.value &&
    auth.platformSensitiveWrite.value === true &&
    (!mfaChecked.value || aalCurrent.value === 'aal2')
  );

  const captureScope = (channel = null, reqGen = null) => {
    const identity = auth.captureIdentity();
    if (disposed || !identity?.userId || mode.value !== 'platform' ||
        auth.isPlatformAdmin.value !== true || auth.authError.value) {
      return null;
    }
    return {
      identity,
      generation,
      mode: mode.value,
      section: activeSection.value,
      selectedClubId: selectedClubId.value,
      selectedAccountId: selectedAccountId.value,
      channel,
      reqGen,
      platform: {
        view: auth.accountContext.value?.platform?.view === true,
        export: auth.accountContext.value?.platform?.export === true,
        sensitive_write: auth.accountContext.value?.platform?.sensitive_write === true
      }
    };
  };

  const isCurrentScope = scope => {
    if (disposed || !scope || scope.generation !== generation) return false;
    if (!auth.isCurrentIdentity(scope.identity)) return false;
    if (mode.value !== 'platform' || scope.mode !== 'platform') return false;
    if (auth.isPlatformAdmin.value !== true || auth.authError.value) return false;
    const plat = auth.accountContext.value?.platform;
    if ((plat?.view === true) !== scope.platform.view ||
        (plat?.export === true) !== scope.platform.export ||
        (plat?.sensitive_write === true) !== scope.platform.sensitive_write) {
      return false;
    }
    if (scope.channel && scope.reqGen !== channelGen[scope.channel]) return false;
    if ((scope.channel === 'clubDetail' || scope.channel === 'invitations') &&
        selectedClubId.value !== scope.selectedClubId) return false;
    if (scope.channel === 'roles' && selectedAccountId.value !== scope.selectedAccountId) return false;
    return true;
  };

  let activeRequestMeta = null;
  const service = injectedService || createPlatformAdministrationService({
    client,
    captureScope: () => captureScope(activeRequestMeta?.channel || null, activeRequestMeta?.reqGen ?? null),
    isCurrentScope
  });

  function withChannel(channel, fn) {
    const reqGen = ++channelGen[channel];
    const scope = captureScope(channel, reqGen);
    if (!scope) return { scope: null, promise: Promise.resolve(null) };
    activeRequestMeta = { channel, reqGen };
    let promise;
    try {
      promise = fn(scope);
    } finally {
      activeRequestMeta = null;
    }
    return { scope, promise };
  }

  // --- Area 1: Overview ---
  const overview = Vue.ref(null);
  const overviewLoading = Vue.ref(false);
  const overviewError = Vue.ref('');
  const backendPending = Vue.ref(false);
  const denied = Vue.ref(false);

  // --- Area 2: Clubs & Detail & First-Admin Invitations ---
  const clubQuery = Vue.ref('');
  const clubFilterNeedsAdmin = Vue.ref(false);
  const clubs = Vue.ref([]);
  const clubsNextCursor = Vue.ref(null);
  const clubsLoaded = Vue.ref(false);
  const clubsLoading = Vue.ref(false);
  const clubsError = Vue.ref('');

  const filteredClubs = Vue.computed(() =>
    clubFilterNeedsAdmin.value
      ? clubs.value.filter(c => c.onboarding !== 'appointed' && c.status === 'active')
      : clubs.value
  );
  const awaitingAdminClubs = Vue.computed(() =>
    clubs.value.filter(c => c.onboarding !== 'appointed' && c.status === 'active')
  );

  // Create Club
  const createClubOpen = Vue.ref(false);
  const createClubConfirming = Vue.ref(false);
  const createClubForm = Vue.ref({ name: '', reason: '' });
  const createClubBusy = Vue.ref(false);
  const createClubError = Vue.ref('');
  const createClubNotice = Vue.ref('');
  const createClubUncertain = Vue.ref(false);
  let createClubRequestKey = '';
  let createClubRequestId = '';

  // Club Detail
  const clubDetail = Vue.ref(null);
  const clubAdmins = Vue.ref([]);
  const clubAdminsNextCursor = Vue.ref(null);
  const clubDetailLoading = Vue.ref(false);
  const clubDetailError = Vue.ref('');

  // Club Invitations
  const clubInvitations = Vue.ref([]);
  const clubInvitationsNextCursor = Vue.ref(null);
  const clubInvitationsLoaded = Vue.ref(false);
  const clubInvitationsLoading = Vue.ref(false);
  const clubInvitationsError = Vue.ref('');

  const inviteOpen = Vue.ref(false);
  const inviteConfirming = Vue.ref(false);
  const inviteForm = Vue.ref({ email: '', mode: 'email', reason: '' });
  const inviteBusy = Vue.ref(false);
  const inviteError = Vue.ref('');
  const inviteNotice = Vue.ref('');
  const inviteUncertain = Vue.ref(false);
  const issuedReceipt = Vue.ref(null);
  let inviteRequestKey = '';
  let inviteRequestId = '';

  const inviteActionPending = Vue.ref(null); // { kind: 'replace'|'revoke', row, mode: 'email'|'private', reason: '' }
  const inviteActionBusy = Vue.ref(false);
  const inviteActionError = Vue.ref('');
  const inviteActionNotice = Vue.ref('');

  // --- Area 3: Accounts & Roles & Direct Set Admin ---
  const accountQuery = Vue.ref('');
  const accountEmailQuery = Vue.ref('');
  const accountClubId = Vue.ref('');
  const accounts = Vue.ref([]);
  const accountsNextCursor = Vue.ref(null);
  const accountsLoaded = Vue.ref(false);
  const accountsLoading = Vue.ref(false);
  const accountsError = Vue.ref('');

  const selectedAccount = Vue.computed(() =>
    accounts.value.find(a => a.id === selectedAccountId.value) || null
  );
  const accountRoles = Vue.ref([]);
  const accountRolesNextCursor = Vue.ref(null);
  const accountRolesLoaded = Vue.ref(false);
  const accountRolesLoading = Vue.ref(false);
  const accountRolesError = Vue.ref('');

  // Pending Club Admin grant/revoke confirmation (never arbitrary UUID textbox)
  const setAdminPending = Vue.ref(null); // { organizationId, clubName, administrators, userId, displayName, grant: boolean, reason: '' }
  const setAdminBusy = Vue.ref(false);
  const setAdminError = Vue.ref('');
  const setAdminNotice = Vue.ref('');

  // --- Area 4: Activity ---
  const activityItems = Vue.ref([]);
  const activityNextCursor = Vue.ref(null);
  const activityLoaded = Vue.ref(false);
  const activityLoading = Vue.ref(false);
  const activityError = Vue.ref('');

  function clearMfaSecrets() {
    mfaCode.value = '';
    mfaEnrollFactorId.value = '';
    mfaEnrollQrSrc.value = '';
    mfaEnrollSecret.value = '';
    mfaEnrollOpen.value = false;
  }

  function clearPendingWrites() {
    createClubConfirming.value = false;
    inviteConfirming.value = false;
    inviteActionPending.value = null;
    setAdminPending.value = null;
  }

  function clearReceipt() {
    issuedReceipt.value = null;
  }

  function clearClubDetailState() {
    channelGen.clubDetail++;
    channelGen.invitations++;
    selectedClubId.value = '';
    clubDetail.value = null;
    clubAdmins.value = [];
    clubAdminsNextCursor.value = null;
    clubDetailLoading.value = false;
    clubDetailError.value = '';
    clubInvitations.value = [];
    clubInvitationsNextCursor.value = null;
    clubInvitationsLoaded.value = false;
    clubInvitationsLoading.value = false;
    clubInvitationsError.value = '';
    inviteOpen.value = false;
    inviteConfirming.value = false;
    inviteForm.value = { email: '', mode: 'email', reason: '' };
    inviteBusy.value = false;
    inviteError.value = '';
    inviteNotice.value = '';
    inviteUncertain.value = false;
    inviteRequestKey = '';
    inviteRequestId = '';
    clearReceipt();
    inviteActionPending.value = null;
    inviteActionBusy.value = false;
    inviteActionError.value = '';
    inviteActionNotice.value = '';
  }

  function clearAccountRolesState() {
    channelGen.roles++;
    selectedAccountId.value = '';
    accountRoles.value = [];
    accountRolesNextCursor.value = null;
    accountRolesLoaded.value = false;
    accountRolesLoading.value = false;
    accountRolesError.value = '';
  }

  function clear({ keepSection = false } = {}) {
    generation++;
    for (const k of Object.keys(channelGen)) channelGen[k]++;
    if (!keepSection) activeSection.value = 'overview';
    overview.value = null;
    overviewLoading.value = false;
    overviewError.value = '';
    backendPending.value = false;
    denied.value = false;

    clubQuery.value = '';
    clubFilterNeedsAdmin.value = false;
    clubs.value = [];
    clubsNextCursor.value = null;
    clubsLoaded.value = false;
    clubsLoading.value = false;
    clubsError.value = '';

    createClubOpen.value = false;
    createClubConfirming.value = false;
    createClubForm.value = { name: '', reason: '' };
    createClubBusy.value = false;
    createClubError.value = '';
    createClubNotice.value = '';
    createClubUncertain.value = false;
    createClubRequestKey = '';
    createClubRequestId = '';

    clearClubDetailState();

    accountQuery.value = '';
    accountEmailQuery.value = '';
    accountClubId.value = '';
    accounts.value = [];
    accountsNextCursor.value = null;
    accountsLoaded.value = false;
    accountsLoading.value = false;
    accountsError.value = '';
    clearAccountRolesState();

    setAdminPending.value = null;
    setAdminBusy.value = false;
    setAdminError.value = '';
    setAdminNotice.value = '';

    activityItems.value = [];
    activityNextCursor.value = null;
    activityLoaded.value = false;
    activityLoading.value = false;
    activityError.value = '';

    clearMfaSecrets();
    mfaStepUpOpen.value = false;
    mfaBusy.value = false;
    mfaError.value = '';
    mfaNotice.value = '';
    aalCurrent.value = '';
    aalNext.value = '';
    mfaChecked.value = false;
    mfaUnavailable.value = false;
    mfaFactors.value = [];
    mfaSelectedFactorId.value = '';
  }

  // --- MFA / TOTP Step-Up Actions ---
  async function inspectMfa() {
    if (!canView.value) return false;
    const reqGen = ++channelGen.mfa;
    const scope = captureScope('mfa', reqGen);
    if (!scope) return false;
    mfaError.value = '';
    const mfaApi = client?.auth?.mfa;
    if (!mfaApi || typeof mfaApi.getAuthenticatorAssuranceLevel !== 'function' || typeof mfaApi.listFactors !== 'function') {
      mfaUnavailable.value = true;
      mfaChecked.value = true;
      aalCurrent.value = 'aal1';
      aalNext.value = 'aal1';
      mfaFactors.value = [];
      return false;
    }
    mfaBusy.value = true;
    try {
      const aalRes = await mfaApi.getAuthenticatorAssuranceLevel();
      if (!isCurrentScope(scope)) return false;
      if (aalRes?.error) throw aalRes.error;
      const factorRes = await mfaApi.listFactors();
      if (!isCurrentScope(scope)) return false;
      if (factorRes?.error) throw factorRes.error;
      mfaUnavailable.value = false;
      mfaChecked.value = true;
      aalCurrent.value = aalRes?.data?.currentLevel || 'aal1';
      aalNext.value = aalRes?.data?.nextLevel || aalCurrent.value;
      const verifiedTotp = (factorRes?.data?.totp || []).filter(f => f && f.status === 'verified' && typeof f.id === 'string');
      mfaFactors.value = verifiedTotp.map(f => ({
        id: f.id,
        friendly_name: trim(f.friendly_name) || 'Authenticator app'
      }));
      if (mfaFactors.value.length && !mfaFactors.value.some(f => f.id === mfaSelectedFactorId.value)) {
        mfaSelectedFactorId.value = mfaFactors.value[0].id;
      }
      return true;
    } catch {
      if (!isCurrentScope(scope)) return false;
      mfaUnavailable.value = true;
      mfaChecked.value = true;
      aalCurrent.value = 'aal1';
      mfaError.value = 'Two-factor authentication status could not be verified. Sensitive writes remain disabled.';
      return false;
    } finally {
      if (isCurrentScope(scope)) mfaBusy.value = false;
    }
  }

  async function openStepUp() {
    if (!canView.value) return false;
    clearMfaSecrets();
    mfaError.value = '';
    mfaNotice.value = '';
    mfaStepUpOpen.value = true;
    await inspectMfa();
    return true;
  }

  function closeStepUp() {
    if (mfaBusy.value) return;
    clearMfaSecrets();
    mfaStepUpOpen.value = false;
    mfaError.value = '';
  }

  async function startTotpEnroll() {
    if (!canView.value || mfaBusy.value || mfaFactors.value.length > 0) return false;
    const mfaApi = client?.auth?.mfa;
    if (!mfaApi || typeof mfaApi.enroll !== 'function') {
      mfaUnavailable.value = true;
      mfaError.value = 'TOTP enrollment is unavailable on this session.';
      return false;
    }
    const reqGen = ++channelGen.mfa;
    const scope = captureScope('mfa', reqGen);
    if (!scope) return false;
    clearMfaSecrets();
    mfaBusy.value = true;
    mfaError.value = '';
    mfaNotice.value = '';
    try {
      const friendlyName = trim(mfaFriendlyName.value).slice(0, 80) || 'Sideline Diary Platform Admin';
      const { data, error } = await mfaApi.enroll({ factorType: 'totp', friendlyName });
      if (!isCurrentScope(scope)) return false;
      if (error || !data?.id || !data?.totp?.qr_code) throw error || new Error('Enrollment unavailable');
      const qrSrc = toSafeQrImageSrc(data.totp.qr_code);
      if (!qrSrc) throw new Error('Invalid QR code format');
      mfaEnrollFactorId.value = data.id;
      mfaEnrollQrSrc.value = qrSrc;
      mfaEnrollSecret.value = trim(data.totp.secret || '');
      mfaEnrollOpen.value = true;
      return true;
    } catch {
      if (!isCurrentScope(scope)) return false;
      clearMfaSecrets();
      mfaError.value = 'Authenticator app setup is unavailable or could not be started. Sensitive writes remain disabled.';
      return false;
    } finally {
      if (isCurrentScope(scope)) mfaBusy.value = false;
    }
  }

  async function verifyTotp() {
    if (!canView.value || mfaBusy.value) return false;
    const code = trim(mfaCode.value);
    if (!TOTP_CODE_RE.test(code)) {
      mfaError.value = 'Enter the 6-digit code from your authenticator app.';
      return false;
    }
    const factorId = mfaEnrollOpen.value ? mfaEnrollFactorId.value : mfaSelectedFactorId.value;
    if (!factorId) {
      mfaError.value = 'Select a verified authenticator factor first.';
      return false;
    }
    const mfaApi = client?.auth?.mfa;
    if (!mfaApi || typeof mfaApi.challenge !== 'function' || typeof mfaApi.verify !== 'function') {
      mfaError.value = 'TOTP verification is unavailable on this session.';
      return false;
    }
    const reqGen = ++channelGen.mfa;
    const scope = captureScope('mfa', reqGen);
    if (!scope) return false;
    const priorSection = activeSection.value;
    const priorClubId = selectedClubId.value;
    mfaBusy.value = true;
    mfaError.value = '';
    mfaNotice.value = '';
    try {
      const challenge = await mfaApi.challenge({ factorId });
      if (!isCurrentScope(scope)) return false;
      if (challenge?.error || !challenge?.data?.id) throw challenge?.error || new Error('Challenge failed');

      const verified = await mfaApi.verify({
        factorId,
        challengeId: challenge.data.id,
        code: String(code)
      });
      // Immediately discard code, QR, and secret on completion or failure.
      clearMfaSecrets();
      if (!isCurrentScope(scope)) return false;
      if (verified?.error) throw verified.error;

      // Recheck identity & AAL2 directly on the updated session.
      const userCheck = await client.auth.getUser();
      if (!isCurrentScope(scope)) return false;
      if (userCheck?.error || userCheck?.data?.user?.id !== scope.identity.userId) {
        throw new Error('Identity mismatch after verification');
      }
      const aalCheck = await mfaApi.getAuthenticatorAssuranceLevel();
      if (!isCurrentScope(scope)) return false;
      if (aalCheck?.error || aalCheck?.data?.currentLevel !== 'aal2') {
        aalCurrent.value = aalCheck?.data?.currentLevel || 'aal1';
        mfaError.value = 'Session did not reach AAL2 after verification. Sensitive writes remain disabled.';
        return false;
      }

      // Never auto-replay pending writes: clear all pre-step-up confirmation dialogs.
      clearPendingWrites();
      mfaBusy.value = false;
      mfaStepUpOpen.value = false;

      // Reload account context so server refreshes platform.sensitive_write under AAL2.
      await onReloadContext({ targetSection: priorSection, targetClubId: priorClubId });

      // Refresh local MFA status after context reload if still in platform workspace for same user.
      if (auth.authUser.value?.id === scope.identity.userId && mode.value === 'platform' && auth.isPlatformAdmin.value) {
        await inspectMfa();
        if (aalCurrent.value === 'aal2' && auth.platformSensitiveWrite.value) {
          mfaNotice.value = 'Two-factor verification active (AAL2). Please review and explicitly confirm your action.';
        } else if (aalCurrent.value === 'aal2') {
          mfaNotice.value = 'Two-factor verification active (AAL2), but your platform grant does not permit sensitive writes.';
        }
      }
      return true;
    } catch {
      clearMfaSecrets();
      if (isCurrentScope(scope)) {
        mfaError.value = 'Verification failed. Check the 6-digit code and try again. Sensitive writes remain disabled.';
      }
      return false;
    } finally {
      clearMfaSecrets();
      if (isCurrentScope(scope)) mfaBusy.value = false;
    }
  }

  // --- Area 1: Overview Load ---
  async function loadOverview() {
    if (!canView.value) return false;
    overviewLoading.value = true;
    overviewError.value = '';
    const { scope, promise } = withChannel('overview', () => service.overview());
    if (!scope) {
      overviewLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      overview.value = validateOverview(raw);
      backendPending.value = false;
      denied.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) {
        denied.value = true;
        overview.value = null;
      } else if (cause.status === 503) {
        backendPending.value = true;
      }
      overviewError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) overviewLoading.value = false;
    }
  }

  // --- Area 2: Clubs List, Create Club, Club Detail, First-Admin Invitations ---
  async function loadClubs(append = false) {
    if (!canView.value || (append && !clubsNextCursor.value)) return false;
    const queryText = trim(clubQuery.value);
    if (queryText.length > 254) {
      clubsError.value = 'Search query must be 254 characters or fewer.';
      return false;
    }
    if (!append) {
      clubs.value = [];
      clubsNextCursor.value = null;
      clubsLoaded.value = false;
    }
    clubsLoading.value = true;
    clubsError.value = '';
    const cursor = append ? clubsNextCursor.value : null;
    const { scope, promise } = withChannel('clubs', () =>
      service.clubs({ query: queryText || null, cursor, limit: 25 })
    );
    if (!scope) {
      clubsLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateClubList(raw);
      const seen = new Set(clubs.value.map(c => c.id));
      if (append && page.items.some(c => seen.has(c.id))) {
        throw Object.assign(new Error('Club list changed; refresh before continuing.'), { status: 409 });
      }
      clubs.value = append ? [...clubs.value, ...page.items] : page.items;
      clubsNextCursor.value = page.nextCursor;
      clubsLoaded.value = true;
      backendPending.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 401 || cause.status === 403) denied.value = true;
      else if (cause.status === 503) backendPending.value = true;
      clubsError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) clubsLoading.value = false;
    }
  }

  function openCreateClub() {
    if (!canView.value || createClubBusy.value) return false;
    createClubError.value = '';
    createClubNotice.value = '';
    createClubConfirming.value = false;
    createClubUncertain.value = false;
    createClubForm.value = { name: '', reason: '' };
    createClubRequestKey = '';
    createClubRequestId = '';
    createClubOpen.value = true;
    return true;
  }

  function cancelCreateClub() {
    if (createClubBusy.value) return;
    createClubOpen.value = false;
    createClubConfirming.value = false;
    createClubError.value = '';
    createClubUncertain.value = false;
    createClubRequestKey = '';
    createClubRequestId = '';
  }

  function validateCreateClubDraft() {
    const name = trim(createClubForm.value.name);
    const reason = trim(createClubForm.value.reason);
    if (name.length < 1 || name.length > 120 || CTRL_RE.test(name)) {
      return { error: 'Enter a club name of 1 to 120 characters without control characters.' };
    }
    if (reason.length < 1 || reason.length > 500) {
      return { error: 'Enter a reason of 1 to 500 characters (avoid contact details).' };
    }
    return { name, reason };
  }

  function reviewCreateClub() {
    if (!createClubOpen.value || createClubBusy.value) return false;
    const check = validateCreateClubDraft();
    if (check.error) {
      createClubError.value = check.error;
      return false;
    }
    if (!canSensitiveWrite.value) {
      createClubError.value = 'Two-factor verification (AAL2) is required before creating a club.';
      return false;
    }
    createClubError.value = '';
    createClubConfirming.value = true;
    return true;
  }

  async function confirmCreateClub() {
    if (!createClubOpen.value || !createClubConfirming.value || createClubBusy.value) return false;
    const check = validateCreateClubDraft();
    if (check.error) {
      createClubError.value = check.error;
      createClubConfirming.value = false;
      return false;
    }
    if (!canSensitiveWrite.value) {
      createClubError.value = 'Two-factor verification (AAL2) is required before creating a club.';
      createClubConfirming.value = false;
      return false;
    }
    const payloadKey = `${check.name}\n${check.reason}`;
    if (payloadKey !== createClubRequestKey || !UUID.test(createClubRequestId)) {
      const freshId = createRequestId();
      if (!UUID.test(freshId || '')) {
        createClubError.value = 'This browser cannot safely generate a request key.';
        return false;
      }
      createClubRequestKey = payloadKey;
      createClubRequestId = freshId;
    }
    const scope = captureScope();
    if (!scope) return false;
    createClubBusy.value = true;
    createClubError.value = '';
    createClubNotice.value = '';
    try {
      const raw = await service.createClub({
        name: check.name,
        requestId: createClubRequestId,
        reason: check.reason
      });
      if (!isCurrentScope(scope)) return false;
      const receipt = validateCreateClubResponse(raw);
      createClubBusy.value = false;
      createClubOpen.value = false;
      createClubConfirming.value = false;
      createClubUncertain.value = false;
      createClubForm.value = { name: '', reason: '' };
      createClubRequestKey = '';
      createClubRequestId = '';
      createClubNotice.value = receipt.created
        ? `Club "${receipt.club.name}" created. Appoint an existing Club Admin or send a first-administrator invitation below.`
        : `Club "${receipt.club.name}" was already created for this request.`;
      await Promise.all([loadOverview(), loadClubs(false)]);
      if (isCurrentScope(scope)) {
        await selectClub(receipt.club.id);
      }
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 409) {
        createClubRequestKey = '';
        createClubRequestId = '';
        createClubConfirming.value = false;
        createClubUncertain.value = false;
      } else if (!cause.status || cause.status >= 500) {
        // Keep identical payload + requestId for deliberate retry after checking Clubs list.
        createClubUncertain.value = true;
      } else if (cause.status === 401 || cause.status === 403) {
        createClubConfirming.value = false;
      }
      createClubError.value = mapPlatformError(cause, 'createClub');
      return false;
    } finally {
      if (isCurrentScope(scope)) createClubBusy.value = false;
    }
  }

  async function selectClub(orgId) {
    if (!canView.value || !UUID.test(orgId || '')) return false;
    clearClubDetailState();
    selectedClubId.value = orgId;
    accountClubId.value = orgId;
    const [detailOk] = await Promise.all([
      loadClubDetail(false),
      loadClubInvitations(false)
    ]);
    return detailOk;
  }

  async function loadClubDetail(append = false) {
    const orgId = selectedClubId.value;
    if (!canView.value || !UUID.test(orgId || '') || (append && !clubAdminsNextCursor.value)) return false;
    if (!append) {
      clubAdmins.value = [];
      clubAdminsNextCursor.value = null;
    }
    clubDetailLoading.value = true;
    clubDetailError.value = '';
    const cursor = append ? clubAdminsNextCursor.value : null;
    const { scope, promise } = withChannel('clubDetail', () =>
      service.club({ organizationId: orgId, cursor, limit: 25 })
    );
    if (!scope) {
      clubDetailLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateClubDetail(raw, orgId);
      const seen = new Set(clubAdmins.value.map(a => a.id));
      if (append && page.items.some(a => seen.has(a.id))) {
        throw Object.assign(new Error('Club administrator list changed; refresh before continuing.'), { status: 409 });
      }
      clubDetail.value = page.club;
      clubAdmins.value = append ? [...clubAdmins.value, ...page.items] : page.items;
      clubAdminsNextCursor.value = page.nextCursor;
      // Keep club summary in clubs list synchronized
      const idx = clubs.value.findIndex(c => c.id === page.club.id);
      if (idx >= 0) clubs.value = clubs.value.map((c, i) => (i === idx ? page.club : c));
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      clubDetailError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) clubDetailLoading.value = false;
    }
  }

  async function loadClubInvitations(append = false, { keepReceipt = false } = {}) {
    const orgId = selectedClubId.value;
    if (!canView.value || !UUID.test(orgId || '') || (append && !clubInvitationsNextCursor.value)) return false;
    if (!append) {
      clubInvitations.value = [];
      clubInvitationsNextCursor.value = null;
      clubInvitationsLoaded.value = false;
      inviteActionPending.value = null;
      if (!keepReceipt) clearReceipt();
    }
    clubInvitationsLoading.value = true;
    clubInvitationsError.value = '';
    const cursor = append ? clubInvitationsNextCursor.value : null;
    const { scope, promise } = withChannel('invitations', () =>
      service.invitations({ organizationId: orgId, cursor, limit: 25 })
    );
    if (!scope) {
      clubInvitationsLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateInvitationList(raw, orgId);
      const seen = new Set(clubInvitations.value.map(i => i.id));
      if (append && page.items.some(i => seen.has(i.id))) {
        throw Object.assign(new Error('Invitation list changed; refresh before continuing.'), { status: 409 });
      }
      clubInvitations.value = append ? [...clubInvitations.value, ...page.items] : page.items;
      clubInvitationsNextCursor.value = page.nextCursor;
      clubInvitationsLoaded.value = true;
      inviteUncertain.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      clubInvitationsError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) clubInvitationsLoading.value = false;
    }
  }

  const canIssueFirstAdminInvite = Vue.computed(() =>
    canView.value &&
    clubDetail.value?.status === 'active' &&
    clubDetail.value?.onboarding === 'needs_admin' &&
    !clubInvitations.value.some(inv => inv.status === 'pending')
  );

  function openInviteForm() {
    if (!canIssueFirstAdminInvite.value || inviteBusy.value) return false;
    inviteError.value = '';
    inviteNotice.value = '';
    inviteConfirming.value = false;
    inviteUncertain.value = false;
    inviteRequestKey = '';
    inviteRequestId = '';
    inviteForm.value = { email: '', mode: 'email', reason: '' };
    inviteOpen.value = true;
    return true;
  }

  function cancelInviteForm() {
    if (inviteBusy.value) return;
    inviteOpen.value = false;
    inviteConfirming.value = false;
    inviteError.value = '';
    inviteRequestKey = '';
    inviteRequestId = '';
  }

  function validateInviteDraft() {
    const email = trim(inviteForm.value.email).toLowerCase();
    const modeVal = inviteForm.value.mode;
    const reason = trim(inviteForm.value.reason);
    if (!email || email.length > 254 || !EMAIL_RE.test(email)) {
      return { error: 'Enter a valid recipient email address (max 254 characters).' };
    }
    if (!['email', 'private'].includes(modeVal)) {
      return { error: 'Choose Email or Private link delivery.' };
    }
    if (reason.length < 1 || reason.length > 500) {
      return { error: 'Enter a reason of 1 to 500 characters (avoid contact details).' };
    }
    return { email, mode: modeVal, reason };
  }

  function reviewInvite() {
    if (!inviteOpen.value || inviteBusy.value || inviteUncertain.value) return false;
    const check = validateInviteDraft();
    if (check.error) {
      inviteError.value = check.error;
      return false;
    }
    if (!canSensitiveWrite.value) {
      inviteError.value = 'Two-factor verification (AAL2) is required to issue a Club Admin invitation.';
      return false;
    }
    inviteError.value = '';
    inviteConfirming.value = true;
    return true;
  }

  async function confirmInvite() {
    if (!inviteOpen.value || !inviteConfirming.value || inviteBusy.value || inviteUncertain.value) return false;
    const orgId = selectedClubId.value;
    if (!UUID.test(orgId || '')) return false;
    const check = validateInviteDraft();
    if (check.error) {
      inviteError.value = check.error;
      inviteConfirming.value = false;
      return false;
    }
    if (!canSensitiveWrite.value) {
      inviteError.value = 'Two-factor verification (AAL2) is required to issue a Club Admin invitation.';
      inviteConfirming.value = false;
      return false;
    }
    const payloadKey = JSON.stringify([orgId, check.mode, check.email, check.reason]);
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
        requestId: inviteRequestId,
        reason: check.reason
      });
      if (!isCurrentScope(scope)) return false;
      const receipt = validateClubAdminInviteReceipt(raw, check.mode, check.email);
      inviteBusy.value = false;
      inviteOpen.value = false;
      inviteConfirming.value = false;
      inviteForm.value = { email: '', mode: 'email', reason: '' };
      inviteRequestKey = '';
      inviteRequestId = '';
      issuedReceipt.value = receipt;
      if (receipt.mode === 'private') {
        inviteNotice.value = `Private first-administrator invitation link created for ${receipt.email}. Copy it now — it is held in memory only.`;
      } else if (receipt.delivery_status === 'accepted') {
        inviteNotice.value = `Invitation email accepted by delivery provider for ${receipt.email}. Inbox delivery is confirmed separately in the mailbox.`;
      } else {
        inviteNotice.value = `Invitation for ${receipt.email} was created and remains pending, but email delivery failed. Use Replace after 60 seconds to retry by email or private link.`;
      }
      await Promise.all([
        loadOverview(),
        loadClubDetail(false),
        loadClubInvitations(false, { keepReceipt: true })
      ]);
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (!cause.status || cause.status >= 500) {
        inviteUncertain.value = true;
        inviteConfirming.value = false;
      } else if (cause.status === 409) {
        inviteRequestKey = '';
        inviteRequestId = '';
        inviteConfirming.value = false;
      } else if (cause.status === 401 || cause.status === 403) {
        inviteConfirming.value = false;
      }
      inviteError.value = mapPlatformError(cause, 'invite');
      return false;
    } finally {
      if (isCurrentScope(scope)) inviteBusy.value = false;
    }
  }

  function canReplaceInvitation(row) {
    return !!row && row.status === 'pending' && row.own_invitation === true && row.revision < 5;
  }

  function canRevokeInvitation(row) {
    return !!row && row.status === 'pending';
  }

  function startInvitationAction(kind, row) {
    if (inviteActionBusy.value || inviteUncertain.value || !clubInvitationsLoaded.value) return false;
    const current = clubInvitations.value.find(i => i.id === row?.id && i.revision === row?.revision);
    if (!current) return false;
    if (kind === 'replace' && !canReplaceInvitation(current)) return false;
    if (kind === 'revoke' && !canRevokeInvitation(current)) return false;
    inviteActionError.value = '';
    inviteActionNotice.value = '';
    inviteActionPending.value = { kind, row: current, mode: 'email', reason: '' };
    return true;
  }

  function cancelInvitationAction() {
    if (inviteActionBusy.value) return;
    inviteActionPending.value = null;
    inviteActionError.value = '';
  }

  async function commitInvitationAction() {
    const pending = inviteActionPending.value;
    if (!pending || inviteActionBusy.value || inviteUncertain.value) return false;
    if (!canSensitiveWrite.value) {
      inviteActionError.value = 'Two-factor verification (AAL2) is required to manage invitations.';
      return false;
    }
    const reason = trim(pending.reason);
    if (reason.length < 1 || reason.length > 500) {
      inviteActionError.value = 'Enter a reason of 1 to 500 characters (avoid contact details).';
      return false;
    }
    const scope = captureScope();
    if (!scope) return false;
    inviteActionBusy.value = true;
    inviteActionError.value = '';
    inviteActionNotice.value = '';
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
        const receipt = validateClubAdminInviteReceipt(raw, pending.mode, pending.row.email || '');
        inviteActionBusy.value = false;
        inviteActionPending.value = null;
        issuedReceipt.value = receipt;
        if (receipt.mode === 'private') {
          inviteActionNotice.value = `Replacement link created (revision ${receipt.revision}). Earlier links are now invalid.`;
        } else if (receipt.delivery_status === 'accepted') {
          inviteActionNotice.value = `Replacement email accepted by delivery provider (revision ${receipt.revision}). Earlier links are now invalid.`;
        } else {
          inviteActionNotice.value = `Invitation replaced (revision ${receipt.revision}), but email delivery failed. Wait 60 seconds and retry or use Private link.`;
        }
        await Promise.all([
          loadClubDetail(false),
          loadClubInvitations(false, { keepReceipt: true })
        ]);
        return true;
      }
      if (pending.kind === 'revoke') {
        const raw = await service.revoke({
          id: pending.row.id,
          revision: pending.row.revision,
          reason
        });
        if (!isCurrentScope(scope)) return false;
        validateRevokeResponse(raw, pending.row.id);
        inviteActionBusy.value = false;
        inviteActionPending.value = null;
        inviteActionNotice.value = 'Pending Club Admin invitation revoked. Accepted access is managed separately under administrators.';
        await Promise.all([
          loadOverview(),
          loadClubDetail(false),
          loadClubInvitations(false)
        ]);
        return true;
      }
      return false;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (!cause.status || cause.status >= 500) {
        inviteUncertain.value = true;
        inviteActionPending.value = null;
      } else if (cause.status === 409 || cause.status === 410) {
        inviteActionPending.value = null;
        void loadClubInvitations(false);
      }
      inviteActionError.value = mapPlatformError(cause, pending.kind);
      return false;
    } finally {
      if (isCurrentScope(scope)) inviteActionBusy.value = false;
    }
  }

  // --- Area 3: Accounts, Roles, Direct Club Admin Grant/Revoke ---
  async function loadAccounts(append = false) {
    if (!canView.value || (append && !accountsNextCursor.value)) return false;
    const queryText = trim(accountQuery.value);
    const emailText = trim(accountEmailQuery.value).toLowerCase();
    const orgId = UUID.test(accountClubId.value || '') ? accountClubId.value : null;

    if (queryText.length > 254 || emailText.length > 254) {
      accountsError.value = 'Search query and email filter must be 254 characters or fewer.';
      return false;
    }
    if (emailText) {
      if (!orgId) {
        accountsError.value = 'Select an active club before searching by exact email.';
        return false;
      }
      if (!EMAIL_RE.test(emailText)) {
        accountsError.value = 'Enter a complete exact email address.';
        return false;
      }
      if (!canSensitiveWrite.value) {
        accountsError.value = 'Exact email lookup requires two-factor verification (AAL2).';
        return false;
      }
    }
    if (!append) {
      accounts.value = [];
      accountsNextCursor.value = null;
      accountsLoaded.value = false;
      clearAccountRolesState();
    }
    accountsLoading.value = true;
    accountsError.value = '';
    const cursor = append ? accountsNextCursor.value : null;
    const { scope, promise } = withChannel('accounts', () =>
      service.accounts({
        query: queryText || null,
        email: emailText || null,
        organizationId: orgId,
        cursor,
        limit: 25
      })
    );
    if (!scope) {
      accountsLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateAccountList(raw);
      const seen = new Set(accounts.value.map(a => a.id));
      if (append && page.items.some(a => seen.has(a.id))) {
        throw Object.assign(new Error('Account list changed; refresh before continuing.'), { status: 409 });
      }
      accounts.value = append ? [...accounts.value, ...page.items] : page.items;
      accountsNextCursor.value = page.nextCursor;
      accountsLoaded.value = true;
      backendPending.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 503) backendPending.value = true;
      accountsError.value = mapPlatformError(cause, emailText ? 'exactEmail' : 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) accountsLoading.value = false;
    }
  }

  async function selectAccount(userId) {
    if (!canView.value || !UUID.test(userId || '')) return false;
    clearAccountRolesState();
    selectedAccountId.value = userId;
    return loadAccountRoles(false);
  }

  async function loadAccountRoles(append = false) {
    const userId = selectedAccountId.value;
    if (!canView.value || !UUID.test(userId || '') || (append && !accountRolesNextCursor.value)) return false;
    if (!append) {
      accountRoles.value = [];
      accountRolesNextCursor.value = null;
      accountRolesLoaded.value = false;
    }
    accountRolesLoading.value = true;
    accountRolesError.value = '';
    const cursor = append ? accountRolesNextCursor.value : null;
    const { scope, promise } = withChannel('roles', () =>
      service.roles({ userId, cursor, limit: 25 })
    );
    if (!scope) {
      accountRolesLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateRoleList(raw, userId);
      const seen = new Set(accountRoles.value.map(r => r.id));
      if (append && page.items.some(r => seen.has(r.id))) {
        throw Object.assign(new Error('Role list changed; refresh before continuing.'), { status: 409 });
      }
      accountRoles.value = append ? [...accountRoles.value, ...page.items] : page.items;
      accountRolesNextCursor.value = page.nextCursor;
      accountRolesLoaded.value = true;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      accountRolesError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) accountRolesLoading.value = false;
    }
  }

  function startSetAdmin({ organizationId, clubName, administrators = null, userId, displayName, grant }) {
    if (!canView.value || setAdminBusy.value) return false;
    if (!UUID.test(organizationId || '') || !UUID.test(userId || '') || typeof grant !== 'boolean') return false;
    const clubRow = clubDetail.value?.id === organizationId
      ? clubDetail.value
      : clubs.value.find(c => c.id === organizationId);
    const activeAdminCount = administrators ?? (clubRow ? clubRow.administrators : null);
    setAdminError.value = '';
    setAdminNotice.value = '';
    setAdminPending.value = {
      organizationId,
      clubName: trim(clubName) || clubRow?.name || 'Selected club',
      administrators: activeAdminCount,
      userId,
      displayName: trim(displayName) || 'Selected account',
      grant,
      reason: ''
    };
    return true;
  }

  function cancelSetAdmin() {
    if (setAdminBusy.value) return;
    setAdminPending.value = null;
    setAdminError.value = '';
  }

  async function confirmSetAdmin() {
    const pending = setAdminPending.value;
    if (!pending || setAdminBusy.value) return false;
    if (!canSensitiveWrite.value) {
      setAdminError.value = 'Two-factor verification (AAL2) is required to appoint or remove a Club Admin.';
      return false;
    }
    const reason = trim(pending.reason);
    if (reason.length < 1 || reason.length > 500) {
      setAdminError.value = 'Enter a reason of 1 to 500 characters (avoid contact details).';
      return false;
    }
    const scope = captureScope();
    if (!scope) return false;
    setAdminBusy.value = true;
    setAdminError.value = '';
    setAdminNotice.value = '';
    try {
      const raw = await service.setAdmin({
        organizationId: pending.organizationId,
        userId: pending.userId,
        grant: pending.grant,
        reason
      });
      if (!isCurrentScope(scope)) return false;
      const receipt = validateSetAdminResponse(raw, pending.organizationId, pending.userId);
      setAdminBusy.value = false;
      setAdminPending.value = null;
      setAdminNotice.value = receipt.status === 'active'
        ? `${pending.displayName} appointed as Club Admin for ${pending.clubName}.`
        : `${pending.displayName} removed from Club Admin for ${pending.clubName}.`;

      const refreshes = [loadOverview(), loadClubs(false)];
      if (selectedClubId.value === pending.organizationId) {
        refreshes.push(loadClubDetail(false), loadClubInvitations(false));
      }
      if (accountsLoaded.value) refreshes.push(loadAccounts(false));
      if (selectedAccountId.value === pending.userId) refreshes.push(loadAccountRoles(false));
      if (activityLoaded.value) refreshes.push(loadActivity(false));
      await Promise.all(refreshes);
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      setAdminError.value = mapPlatformError(cause, 'setAdmin');
      return false;
    } finally {
      if (isCurrentScope(scope)) setAdminBusy.value = false;
    }
  }

  // --- Area 4: Activity ---
  async function loadActivity(append = false) {
    if (!canView.value || (append && !activityNextCursor.value)) return false;
    if (!append) {
      activityItems.value = [];
      activityNextCursor.value = null;
      activityLoaded.value = false;
    }
    activityLoading.value = true;
    activityError.value = '';
    const before = append ? activityNextCursor.value : null;
    const { scope, promise } = withChannel('activity', () =>
      service.activity({ before, limit: 25 })
    );
    if (!scope) {
      activityLoading.value = false;
      return false;
    }
    try {
      const raw = await promise;
      if (!isCurrentScope(scope)) return false;
      const page = validateActivityList(raw);
      const seen = new Set(activityItems.value.map(e => e.id));
      const fresh = append ? page.items.filter(e => !seen.has(e.id)) : page.items;
      activityItems.value = append ? [...activityItems.value, ...fresh] : page.items;
      activityNextCursor.value = page.nextCursor;
      activityLoaded.value = true;
      backendPending.value = false;
      return true;
    } catch (cause) {
      if (!isCurrentScope(scope) || cause?.name === 'AbortError') return false;
      if (cause.status === 503) backendPending.value = true;
      activityError.value = mapPlatformError(cause, 'read');
      return false;
    } finally {
      if (isCurrentScope(scope)) activityLoading.value = false;
    }
  }

  // --- Navigation & Lifecycle ---
  async function openSection(section, { needsAdminOnly = false, clubId = '' } = {}) {
    if (!SECTIONS.has(section) || !canView.value) return false;
    activeSection.value = section;
    if (section === 'overview') {
      await Promise.all([loadOverview(), !clubsLoaded.value ? loadClubs(false) : Promise.resolve()]);
      return true;
    }
    if (section === 'clubs') {
      clubFilterNeedsAdmin.value = !!needsAdminOnly;
      if (!clubsLoaded.value) await loadClubs(false);
      if (clubId && UUID.test(clubId)) await selectClub(clubId);
      return true;
    }
    if (section === 'accounts') {
      if (clubId && UUID.test(clubId)) accountClubId.value = clubId;
      if (!clubsLoaded.value) void loadClubs(false);
      if (!accountsLoaded.value || clubId) await loadAccounts(false);
      return true;
    }
    if (section === 'activity') {
      await loadActivity(false);
      return true;
    }
    return false;
  }

  async function initialize() {
    if (!canView.value) return false;
    await Promise.all([inspectMfa(), loadOverview(), loadClubs(false)]);
    return true;
  }

  Vue.watch(mode, next => {
    if (next !== 'platform') clear();
  }, { flush: 'sync' });

  if (typeof Vue.getCurrentInstance === 'function' ? Vue.getCurrentInstance() : true) {
    Vue.onUnmounted(() => {
      disposed = true;
      clear();
    });
  }

  return {
    canView, canSensitiveWrite, activeSection, openSection, initialize, clear,
    // MFA / Step-up
    aalCurrent, aalNext, mfaChecked, mfaUnavailable, mfaFactors, mfaSelectedFactorId,
    mfaStepUpOpen, mfaEnrollOpen, mfaFriendlyName, mfaEnrollFactorId, mfaEnrollQrSrc, mfaEnrollSecret,
    mfaCode, mfaBusy, mfaError, mfaNotice,
    inspectMfa, openStepUp, closeStepUp, startTotpEnroll, verifyTotp,
    // Overview
    overview, overviewLoading, overviewError, backendPending, denied, loadOverview,
    // Clubs
    clubQuery, clubFilterNeedsAdmin, clubs, filteredClubs, awaitingAdminClubs,
    clubsNextCursor, clubsLoaded, clubsLoading, clubsError, loadClubs,
    createClubOpen, createClubConfirming, createClubForm, createClubBusy, createClubError, createClubNotice, createClubUncertain,
    openCreateClub, cancelCreateClub, reviewCreateClub, confirmCreateClub,
    selectedClubId, clubDetail, clubAdmins, clubAdminsNextCursor, clubDetailLoading, clubDetailError,
    selectClub, loadClubDetail, clearClubDetailState,
    // First-admin invitations
    clubInvitations, clubInvitationsNextCursor, clubInvitationsLoaded, clubInvitationsLoading, clubInvitationsError,
    canIssueFirstAdminInvite, loadClubInvitations,
    inviteOpen, inviteConfirming, inviteForm, inviteBusy, inviteError, inviteNotice, inviteUncertain, issuedReceipt,
    openInviteForm, cancelInviteForm, reviewInvite, confirmInvite, clearReceipt,
    inviteActionPending, inviteActionBusy, inviteActionError, inviteActionNotice,
    canReplaceInvitation, canRevokeInvitation, startInvitationAction, cancelInvitationAction, commitInvitationAction,
    // Accounts & Roles & Direct Set Admin
    accountQuery, accountEmailQuery, accountClubId, accounts, accountsNextCursor, accountsLoaded, accountsLoading, accountsError,
    loadAccounts, selectedAccountId, selectedAccount, selectAccount,
    accountRoles, accountRolesNextCursor, accountRolesLoaded, accountRolesLoading, accountRolesError, loadAccountRoles,
    setAdminPending, setAdminBusy, setAdminError, setAdminNotice,
    startSetAdmin, cancelSetAdmin, confirmSetAdmin,
    // Activity
    activityItems, activityNextCursor, activityLoaded, activityLoading, activityError, loadActivity
  };
}
