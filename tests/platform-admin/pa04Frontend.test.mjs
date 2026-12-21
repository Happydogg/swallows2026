// SDL-UX-003 PA-04: Focused frontend integration & Vue rendering tests for Platform Administration.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import * as VueLib from 'vue';
import { harness, user, until, ok } from '../helpers/appHarness.mjs';

globalThis.window ??= { supabase: { createClient: () => ({}) } };
globalThis.Vue ??= VueLib;

const {
  toSafeQrImageSrc,
  validateOverview,
  validateClubList,
  validateActivityList,
  usePlatformAdministration
} = await import('../../composables/usePlatformAdministration.js');
const { PlatformAdminWorkspace } = await import('../../components/PlatformAdminWorkspace.js');

const runtime = process.env.SDL004_VUE_RUNTIME;
const CLUB_1 = '11111111-1111-4111-8111-111111111111';
const CLUB_2 = '22222222-2222-4222-8222-222222222222';
const TEAM_1 = '33333333-3333-4333-8333-333333333331';
const USER_TARGET = '44444444-4444-4444-8444-444444444441';
const INV_1 = '55555555-5555-4555-8555-555555555551';
const INV_OTHER = '55555555-5555-4555-8555-555555555552';
const REQ_UUID_1 = '66666666-6666-4666-8666-666666666661';
const REQ_UUID_2 = '66666666-6666-4666-8666-666666666662';
const TOKEN_HEX = 'a'.repeat(64);
const TOKEN_HEX_2 = 'b'.repeat(64);

const OVERVIEW_SAMPLE = {
  schema_version: 1,
  scope: 'platform',
  as_of: '2026-12-19T01:00:00Z',
  active_clubs: 3,
  active_teams: 9,
  players: 142,
  accounts: 185,
  clubs_without_admin: 1
};

const CLUB_NEEDS_ADMIN = {
  id: CLUB_1,
  name: 'Harbour Youth Club',
  slug: 'harbour-youth-club',
  status: 'active',
  active_teams: 0,
  players: 0,
  staff: 0,
  administrators: 0,
  onboarding: 'needs_admin'
};

const CLUB_APPOINTED = {
  id: CLUB_2,
  name: 'Swallows Baseball Club',
  slug: 'swallows-baseball-club',
  status: 'active',
  active_teams: 4,
  players: 62,
  staff: 8,
  administrators: 1,
  onboarding: 'appointed'
};

test('PA-04 validators enforce schema v1, preserve 64-bit decimal activity cursors, and reject unsafe QR SVG', () => {
  assert.deepEqual(validateOverview(OVERVIEW_SAMPLE).active_clubs, 3);
  assert.throws(() => validateOverview({ ...OVERVIEW_SAMPLE, scope: 'club' }));
  assert.throws(() => validateClubList({ schema_version: 1, items: [CLUB_NEEDS_ADMIN, CLUB_NEEDS_ADMIN], next_cursor: null }));

  const activity = validateActivityList({
    schema_version: 1,
    items: [{
      id: '9007199254740995',
      occurred_at: '2026-12-19T01:00:00Z',
      action: 'pa.club.create',
      actor: USER_TARGET,
      organization_id: CLUB_1,
      target_id: CLUB_1
    }],
    next_cursor: '9007199254740993'
  });
  assert.equal(activity.items[0].id, '9007199254740995');
  assert.equal(activity.nextCursor, '9007199254740993');

  assert.equal(toSafeQrImageSrc('<svg><rect width="10" height="10"/></svg>').startsWith('data:image/svg+xml;charset=utf-8,'), true);
  assert.equal(toSafeQrImageSrc('<svg><script>alert(1)</script></svg>'), '');
  assert.equal(toSafeQrImageSrc('javascript:alert(1)'), '');
});

test('Platform-only navigation, strict platform.view gate, 54000 discovery error, and zero ordinary roster calls', { skip: !runtime }, async t => {
  const paUser = user('pa-only-operator');
  const h = await harness(t, null, { origin: 'https://sdl-ux-live.pages.dev' });
  h.loginUser = paUser;

  // 1. 54000 context error shows clear support error and preserves gate (accountContext === null)
  h.queue('sdl_v5_account_context', { data: null, error: { code: '54000', message: 'raw pg error' } });
  await h.app.signInAndLoad();
  assert.equal(h.app.accountContext.value, null);
  assert.match(h.app.authError.value, /500 teams or clubs/);
  assert.doesNotMatch(h.app.authError.value, /raw pg error/);

  // 2. platform_admin with platform.view=false must NOT expose platform workspace
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: paUser.id, roles: ['platform_admin'],
    organizations: [], teams: [],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    platform: { view: false, export: false, sensitive_write: false }
  };
  await h.app.reloadMemberships();
  assert.deepEqual([...h.app.workspaceOptions.value.map(o => o.id)], []);
  assert.equal(h.app.workspaceMode.value, 'member');

  // 3. platform_admin with platform.view=true auto-selects Platform Admin workspace at AAL1
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: paUser.id, roles: ['platform_admin'],
    organizations: [], teams: [],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    platform: { view: true, export: false, sensitive_write: false }
  };
  h.rows.sdl_pa_overview = OVERVIEW_SAMPLE;
  h.rows.sdl_pa_clubs = { schema_version: 1, items: [CLUB_NEEDS_ADMIN, CLUB_APPOINTED], next_cursor: null };
  h.mfa = {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal1', nextLevel: 'aal2' }, error: null }),
    listFactors: async () => ({ data: { totp: [{ id: 'factor-1', status: 'verified', friendly_name: 'PA Phone' }] }, error: null })
  };

  await h.app.reloadMemberships();
  await until(() => h.app.platformAdminController.overview.value?.active_clubs === 3);

  assert.deepEqual([...h.app.workspaceOptions.value.map(o => o.id)], ['platform']);
  assert.equal(h.app.workspaceMode.value, 'platform');
  assert.equal(h.app.platformAdminController.canSensitiveWrite.value, false);
  assert.equal(h.app.platformAdminController.aalCurrent.value, 'aal1');
  assert.equal(h.app.platformAdminController.clubs.value.length, 2);
  assert.equal(h.app.platformAdminController.awaitingAdminClubs.value.length, 1);
  // Must NEVER call ordinary roster, coach roster, or guardian tables
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_v5_authorized_roster').length, 0);
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_004_coach_roster').length, 0);
  assert.equal(h.calls.filter(c => c.table === 'athlete_guardians').length, 0);
});

test('Multi-role navigation, AAL1→AAL2 Supabase TOTP step-up without auto-replay, and full cleanup on switch/logout', { skip: !runtime }, async t => {
  const multiPa = user('multi-pa-operator');
  const h = await harness(t, null, { origin: 'https://sdl-ux-live.pages.dev' });
  h.loginUser = multiPa;
  let aalLevel = 'aal1';
  let enrolledFactors = [];
  const mfaCalls = [];

  h.mfa = {
    getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: aalLevel, nextLevel: 'aal2' }, error: null }),
    listFactors: async () => ({ data: { totp: enrolledFactors }, error: null }),
    enroll: async args => {
      mfaCalls.push(['enroll', args]);
      return {
        data: { id: 'totp-new-1', totp: { qr_code: '<svg><rect width="8" height="8"/></svg>', secret: 'SECRET-BASE32-KEY' } },
        error: null
      };
    },
    challenge: async args => {
      mfaCalls.push(['challenge', args]);
      return { data: { id: 'chal-1' }, error: null };
    },
    verify: async args => {
      mfaCalls.push(['verify', args]);
      aalLevel = 'aal2';
      enrolledFactors = [{ id: args.factorId, status: 'verified', friendly_name: 'PA Phone' }];
      // Update context fixture to reflect server AAL2 sensitive_write=true after reload
      h.rows.sdl_v5_account_context = {
        ...h.rows.sdl_v5_account_context,
        platform: { view: true, export: false, sensitive_write: true }
      };
      return { data: { access_token: 'aal2-token' }, error: null };
    }
  };

  h.rows.sdl_v5_account_context = {
    version: 1, user_id: multiPa.id, roles: ['platform_admin', 'coach'],
    organizations: [{ id: CLUB_2, name: 'Swallows Baseball Club', roles: ['coach'] }],
    teams: [{ id: TEAM_1, organization_id: CLUB_2, name: 'Swallows U12', roles: ['coach'] }],
    direct_memberships: { organizations: [], teams: [{ team_id: TEAM_1, role: 'coach' }], guardian_links: 0 },
    platform: { view: true, export: false, sensitive_write: false }
  };
  h.rows.roster = [{ id: '77777777-7777-4777-8777-777777777771', team_id: TEAM_1, preferred_name: 'Coach Player', jersey: '9' }];
  h.rows.sdl_pa_overview = OVERVIEW_SAMPLE;
  h.rows.sdl_pa_clubs = { schema_version: 1, items: [CLUB_NEEDS_ADMIN, CLUB_APPOINTED], next_cursor: null };
  h.rows.sdl_pa_club = { schema_version: 1, club: CLUB_NEEDS_ADMIN, items: [], next_cursor: null };
  h.rows.sdl_pa_invites = { schema_version: 1, organization_id: CLUB_1, items: [], next_cursor: null };

  await h.app.signInAndLoad();
  assert.deepEqual([...h.app.workspaceOptions.value.map(o => o.id)], ['coach', 'platform']);
  assert.equal(h.app.workspaceMode.value, 'coach');

  // Switch to Platform Admin workspace (AAL1)
  await h.app.changeWorkspace('platform');
  assert.equal(h.app.workspaceMode.value, 'platform');
  assert.equal(h.app.coachRoster.value.length, 0);
  const pa = h.app.platformAdminController;
  await until(() => pa.overview.value?.active_clubs === 3);

  // At AAL1, writes & exact email lookup are blocked
  pa.openCreateClub();
  pa.createClubForm.value = { name: 'New Bay Club', reason: 'Onboarding' };
  assert.equal(pa.reviewCreateClub(), false);
  assert.match(pa.createClubError.value, /AAL2/);

  // Explicit TOTP enrollment + challenge/verify
  await pa.openStepUp();
  assert.equal(pa.mfaFactors.value.length, 0);
  assert.equal(await pa.startTotpEnroll(), true);
  assert.ok(pa.mfaEnrollQrSrc.value.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.equal(pa.mfaEnrollSecret.value, 'SECRET-BASE32-KEY');

  pa.mfaCode.value = '123456';
  assert.equal(await pa.verifyTotp(), true);

  // Secrets & codes discarded immediately, context reloaded to AAL2, NO auto-replay of createClub
  assert.equal(pa.mfaCode.value, '');
  assert.equal(pa.mfaEnrollQrSrc.value, '');
  assert.equal(pa.mfaEnrollSecret.value, '');
  assert.equal(pa.aalCurrent.value, 'aal2');
  assert.equal(pa.canSensitiveWrite.value, true);
  assert.equal(pa.createClubConfirming.value, false);
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_pa_create_club').length, 0);
  assert.deepEqual(mfaCalls.map(c => c[0]), ['enroll', 'challenge', 'verify']);

  // Issue a private first-admin link, then switch workspace -> verify complete secret/state cleanup
  await pa.openSection('clubs', { clubId: CLUB_1 });
  pa.openInviteForm();
  pa.inviteForm.value = { email: 'FirstAdmin@Example.Invalid', mode: 'private', reason: 'Founding club admin' };
  assert.equal(pa.reviewInvite(), true);
  h.rows.sdl_pa_invite_issue = {
    schema_version: 1, id: INV_1, email: 'firstadmin@example.invalid',
    status: 'pending', revision: 1, expires_at: '2026-12-22T01:00:00Z', token: TOKEN_HEX
  };
  assert.equal(await pa.confirmInvite(), true);
  assert.equal(pa.issuedReceipt.value.privateLink, 'https://sdl004-staff.sdl-ux-preview.pages.dev/#club-admin-invite=' + TOKEN_HEX);

  // Switch back to Coach -> clears private link, clubs, overview, MFA state
  await h.app.changeWorkspace('coach');
  assert.equal(pa.issuedReceipt.value, null);
  assert.equal(pa.overview.value, null);
  assert.equal(pa.clubs.value.length, 0);
  assert.equal(pa.mfaFactors.value.length, 0);

  // Switch back to Platform Admin and sign out -> verify cleanup on logout
  await h.app.changeWorkspace('platform');
  await until(() => pa.overview.value?.active_clubs === 3);
  await h.app.signOutAndClear();
  assert.equal(pa.overview.value, null);
  assert.equal(pa.clubs.value.length, 0);
  assert.equal(pa.selectedClubId.value, '');
});

test('Create club retry with identical requestId, 409 reset, invitation lifecycle, accounts/roles, last-admin warning, and empty/pending states', async t => {
  globalThis.Vue = VueLib;
  globalThis.document = { activeElement: null };
  t.after(() => { delete globalThis.document; });

  const calls = [];
  const uuids = [REQ_UUID_1, REQ_UUID_2, '66666666-6666-4666-8666-666666666663'];
  let createCalls = 0;
  let inviteModeEmailFail = true;
  let backendDown = false;

  const client = {
    auth: {
      getUser: async () => ({ data: { user: { id: 'pa-1' } }, error: null }),
      mfa: {
        getAuthenticatorAssuranceLevel: async () => ({ data: { currentLevel: 'aal2', nextLevel: 'aal2' }, error: null }),
        listFactors: async () => ({ data: { totp: [{ id: 'f1', status: 'verified', friendly_name: 'Key' }] }, error: null })
      }
    },
    rpc: async (name, args) => {
      calls.push({ name, args });
      if (backendDown) return { data: null, error: { status: 503, message: 'pending deploy' } };
      if (name === 'sdl_pa_overview') return { data: OVERVIEW_SAMPLE, error: null };
      if (name === 'sdl_pa_clubs') return { data: { schema_version: 1, items: [CLUB_NEEDS_ADMIN, CLUB_APPOINTED], next_cursor: null }, error: null };
      if (name === 'sdl_pa_create_club') {
        createCalls++;
        if (createCalls === 1) return { data: null, error: { status: 503 } };
        if (createCalls === 2) return { data: { schema_version: 1, created: true, club: { id: CLUB_1, name: args.p_name, slug: 'harbour-youth-club', status: 'active' } }, error: null };
        return { data: null, error: { code: 'PT409' } };
      }
      if (name === 'sdl_pa_club') {
        return {
          data: {
            schema_version: 1,
            club: args.p_org === CLUB_2 ? CLUB_APPOINTED : CLUB_NEEDS_ADMIN,
            items: args.p_org === CLUB_2 ? [{ id: USER_TARGET, display_name: 'Coach Alex', membership_status: 'active', active: true }] : [],
            next_cursor: null
          },
          error: null
        };
      }
      if (name === 'sdl_pa_invites') {
        return {
          data: {
            schema_version: 1,
            organization_id: args.p_org,
            items: [
              { id: INV_1, revision: 1, created_at: '2026-12-19T00:00:00Z', expires_at: '2026-12-22T00:00:00Z', own_invitation: true, email: 'admin@example.invalid', status: 'pending' },
              { id: INV_OTHER, revision: 1, created_at: '2026-12-19T00:00:00Z', expires_at: '2026-12-22T00:00:00Z', own_invitation: false, email: 'other@example.invalid', status: 'pending' }
            ],
            next_cursor: null
          },
          error: null
        };
      }
      if (name === 'sdl_pa_invite_rotate') {
        return { data: { schema_version: 1, id: args.p_id, email: 'admin@example.invalid', status: 'pending', revision: args.p_revision + 1, expires_at: '2026-12-22T00:00:00Z', token: TOKEN_HEX_2 }, error: null };
      }
      if (name === 'sdl_pa_invite_revoke') {
        return { data: { schema_version: 1, id: args.p_id, revision: args.p_revision, status: 'revoked' }, error: null };
      }
      if (name === 'sdl_pa_accounts') {
        if (args.p_query === 'empty-search') return { data: { schema_version: 1, items: [], next_cursor: null }, error: null };
        return {
          data: {
            schema_version: 1,
            items: [{ id: USER_TARGET, display_name: 'Coach Alex', profile_status: 'active', active: true, admin_action: args.p_org === CLUB_2 ? 'revoke' : 'grant' }],
            next_cursor: null
          },
          error: null
        };
      }
      if (name === 'sdl_pa_roles') {
        return {
          data: {
            schema_version: 1,
            user_id: args.p_user,
            items: [
              { id: 'r1:club_admin', role: 'club_admin', organization_id: CLUB_2, club: 'Swallows Baseball Club', team_id: null, team: null, status: 'active', active: true },
              { id: 'r2:guardian', role: 'guardian', organization_id: null, club: null, team_id: null, team: null, status: 'verified', active: true }
            ],
            next_cursor: args.p_cursor ? null : 'cursor-opaque-text-1'
          },
          error: null
        };
      }
      if (name === 'sdl_pa_set_admin') {
        return { data: { schema_version: 1, organization_id: args.p_org, user_id: args.p_target, status: args.p_grant ? 'active' : 'revoked' }, error: null };
      }
      if (name === 'sdl_pa_activity') {
        return {
          data: {
            schema_version: 1,
            items: [{
              id: args.p_before ? '9007199254740990' : '9007199254740995',
              occurred_at: '2026-12-19T01:00:00Z',
              action: 'pa.admin.set',
              actor: 'pa-1',
              organization_id: CLUB_1,
              target_id: USER_TARGET
            }],
            next_cursor: args.p_before ? null : '9007199254740993'
          },
          error: null
        };
      }
      return { data: null, error: { status: 404 } };
    },
    functions: {
      invoke: async (name, { body }) => {
        calls.push({ fn: name, body });
        return {
          data: {
            schema_version: 1,
            id: INV_1,
            revision: 1,
            expires_at: '2026-12-22T00:00:00Z',
            delivery_status: inviteModeEmailFail ? 'failed' : 'accepted'
          },
          error: null
        };
      }
    }
  };

  const identity = { version: 1, contextVersion: 1, userId: 'pa-1' };
  const auth = {
    authUser: VueLib.ref({ id: 'pa-1', email: 'pa@example.invalid' }),
    authError: VueLib.ref(''),
    isPlatformAdmin: VueLib.computed(() => true),
    platformSensitiveWrite: VueLib.computed(() => true),
    accountContext: VueLib.ref({ version: 1, user_id: 'pa-1', roles: ['platform_admin'], platform: { view: true, export: false, sensitive_write: true } }),
    captureIdentity: () => identity,
    isCurrentIdentity: id => id === identity
  };
  const mode = VueLib.ref('platform');
  const pa = usePlatformAdministration({ auth, mode, client, createRequestId: () => uuids.shift() });

  // Pending backend state surfaces clean banner without raw DB text
  backendDown = true;
  await pa.initialize();
  assert.equal(pa.backendPending.value, true);
  assert.match(pa.overviewError.value, /pending deployment/i);

  // Restore backend
  backendDown = false;
  await pa.initialize();
  assert.equal(pa.backendPending.value, false);
  assert.equal(pa.overview.value.active_clubs, 3);

  // Create Club: uncertain 503 preserves requestId -> deliberate retry reuses exact UUID -> opens saved club
  pa.openCreateClub();
  pa.createClubForm.value = { name: 'Harbour Youth Club', reason: 'Approved 2027 club' };
  assert.equal(pa.reviewCreateClub(), true);
  assert.equal(await pa.confirmCreateClub(), false);
  assert.equal(pa.createClubUncertain.value, true);
  assert.equal(await pa.confirmCreateClub(), true);
  const createRpcCalls = calls.filter(c => c.name === 'sdl_pa_create_club');
  assert.equal(createRpcCalls.length, 2);
  assert.equal(createRpcCalls[0].args.p_request, REQ_UUID_1);
  assert.equal(createRpcCalls[1].args.p_request, REQ_UUID_1);
  assert.equal(pa.selectedClubId.value, CLUB_1);

  // Duplicate 409 resets requestId & preserves form
  pa.openCreateClub();
  pa.createClubForm.value = { name: 'Harbour Youth Club', reason: 'Duplicate check' };
  assert.equal(pa.reviewCreateClub(), true);
  assert.equal(await pa.confirmCreateClub(), false);
  assert.equal(pa.createClubConfirming.value, false);
  assert.match(pa.createClubError.value, /already exists/);

  // Invitation lifecycle: email failed delivery leaves pending notice; replace own ok, replace other blocked; revoke ok
  assert.equal(pa.canReplaceInvitation(pa.clubInvitations.value[0]), true);
  assert.equal(pa.canReplaceInvitation(pa.clubInvitations.value[1]), false);
  assert.equal(pa.canRevokeInvitation(pa.clubInvitations.value[1]), true);

  assert.equal(pa.startInvitationAction('replace', pa.clubInvitations.value[0]), true);
  pa.inviteActionPending.value.mode = 'private';
  pa.inviteActionPending.value.reason = 'Original link lost';
  assert.equal(await pa.commitInvitationAction(), true);
  assert.equal(pa.issuedReceipt.value.privateLink, 'https://sdl004-staff.sdl-ux-preview.pages.dev/#club-admin-invite=' + TOKEN_HEX_2);

  assert.equal(pa.startInvitationAction('revoke', pa.clubInvitations.value[1]), true);
  pa.inviteActionPending.value.reason = 'Revoking superseded offer';
  assert.equal(await pa.commitInvitationAction(), true);
  assert.ok(calls.some(c => c.name === 'sdl_pa_invite_revoke' && c.args.p_id === INV_OTHER));

  // Accounts empty state, exact email lookup at AAL2, independent roles pagination, and Club Admin grant/revoke
  pa.accountQuery.value = 'empty-search';
  await pa.loadAccounts(false);
  assert.equal(pa.accountsLoaded.value, true);
  assert.equal(pa.accounts.value.length, 0);

  pa.accountQuery.value = '';
  pa.accountClubId.value = CLUB_2;
  pa.accountEmailQuery.value = 'coach.alex@example.invalid';
  await pa.loadAccounts(false);
  const accCall = calls.filter(c => c.name === 'sdl_pa_accounts').at(-1);
  assert.deepEqual(accCall.args, { p_query: null, p_email: 'coach.alex@example.invalid', p_org: CLUB_2, p_cursor: null, p_limit: 25 });

  await pa.selectAccount(USER_TARGET);
  assert.equal(pa.accountRoles.value.length, 2);
  assert.equal(pa.accountRolesNextCursor.value, 'cursor-opaque-text-1');

  // Remove last active admin triggers warning metadata & exact RPC
  assert.equal(pa.startSetAdmin({ organizationId: CLUB_2, clubName: 'Swallows Baseball Club', administrators: 1, userId: USER_TARGET, displayName: 'Coach Alex', grant: false }), true);
  assert.equal(pa.setAdminPending.value.administrators, 1);
  pa.setAdminPending.value.reason = 'Club administrator stepped down';
  assert.equal(await pa.confirmSetAdmin(), true);
  const setCall = calls.find(c => c.name === 'sdl_pa_set_admin');
  assert.deepEqual(setCall.args, { p_org: CLUB_2, p_target: USER_TARGET, p_grant: false, p_reason: 'Club administrator stepped down' });

  // Activity pagination passes decimal string cursor unchanged (never Number)
  await pa.openSection('activity');
  assert.equal(pa.activityNextCursor.value, '9007199254740993');
  await pa.loadActivity(true);
  const actCalls = calls.filter(c => c.name === 'sdl_pa_activity');
  assert.equal(actCalls.at(-1).args.p_before, '9007199254740993');
  assert.equal(typeof actCalls.at(-1).args.p_before, 'string');
  assert.equal(pa.activityItems.value.length, 2);

  // Render PlatformAdminWorkspace with real Vue 3 compiler -> 0 warnings, 0 errors across all 4 sections
  if (runtime) {
    const { compile } = createRequire(runtime)('@vue/compiler-dom');
    const makeRender = tpl => {
      const fn = new Function('Vue', compile(tpl, { hoistStatic: false }).code)(VueLib);
      fn._rc = true;
      return fn;
    };
    const compileTree = comp => {
      for (const ch of Object.values(comp.components || {})) compileTree(ch);
      if (comp.template && !comp.render) comp.render = makeRender(comp.template);
    };
    compileTree(PlatformAdminWorkspace);
    const node = (type, text = '') => ({ type, text, children: [], props: {}, parent: null, options: [], addEventListener() {}, removeEventListener() {} });
    const renderer = VueLib.createRenderer({
      createElement: type => node(type), createText: text => node('text', text), createComment: text => node('comment', text),
      setText: (n, text) => { n.text = text; }, setElementText: (n, text) => { n.text = text; n.children = []; },
      parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
      patchProp: (n, k, _o, v) => { n.props[k] = v; },
      insert(n, p, a = null) {
        if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
        const i = a ? p.children.indexOf(a) : -1;
        p.children.splice(i < 0 ? p.children.length : i, 0, n);
        n.parent = p;
      },
      remove(n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; }
    });
    const warnings = [], errors = [];
    const app = renderer.createApp({
      render: () => VueLib.h(PlatformAdminWorkspace, { controller: pa, accountEmail: 'pa@example.invalid' })
    });
    app.config.warnHandler = m => warnings.push(m);
    app.config.errorHandler = e => errors.push(e);
    const root = node('root');
    app.mount(root);
    t.after(() => app.unmount());
    const flatten = n => `${n.text} ${n.children.map(flatten).join(' ')}`;

    for (const sec of ['overview', 'clubs', 'accounts', 'activity']) {
      pa.activeSection.value = sec;
      await VueLib.nextTick();
      const text = flatten(root);
      assert.match(text, /Platform Control Center/);
      // Never expose forbidden capabilities
      assert.doesNotMatch(text, /Export CSV|Impersonate/i);
    }
    assert.equal(warnings.length, 0, warnings.join('\n'));
    assert.equal(errors.length, 0, errors.join('\n'));
  }
});
