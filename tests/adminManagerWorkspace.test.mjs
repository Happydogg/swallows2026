// Focused acceptance & security-boundary tests for Club Admin and Team Manager workspaces,
// including ADMIN-02 Staff Role Delegation (sdl_v5_staff_directory / sdl_v5_set_staff)
// and Team Settings (sdl_v5_team_settings).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { harness, user, until } from './helpers/appHarness.mjs';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const TEAM_U12 = '22222222-2222-4222-8222-222222222222';
const TEAM_U10 = '33333333-3333-4333-8333-333333333333';
const ACTOR_ID = '44444444-4444-4444-8444-444444444444';
const STAFF_1 = '55555555-5555-4555-8555-555555555555';
const STAFF_2 = '66666666-6666-4666-8666-666666666666';
const PLAYER_1 = '77777777-7777-4777-8777-777777777777';

function sampleDirectory(overrides = {}) {
  return {
    schema_version: 1,
    organization_id: ORG_A,
    scope: 'staff_roles_only',
    teams: [
      { id: TEAM_U12, name: 'Swallows U12' },
      { id: TEAM_U10, name: 'Swallows U10' }
    ],
    members: [
      {
        id: STAFF_1,
        name: 'Kenji Tanaka',
        assignments: [
          { team_id: TEAM_U12, role: 'coach', state: 'assigned', allowed_action: 'revoke' },
          { team_id: TEAM_U12, role: 'manager', state: 'unassigned', allowed_action: 'grant' },
          { team_id: TEAM_U10, role: 'coach', state: 'unassigned', allowed_action: 'grant' },
          { team_id: TEAM_U10, role: 'manager', state: 'unassigned', allowed_action: 'grant' }
        ]
      },
      {
        id: STAFF_2,
        name: 'David Lau',
        assignments: [
          { team_id: TEAM_U12, role: 'coach', state: 'unavailable', allowed_action: 'none' },
          { team_id: TEAM_U12, role: 'manager', state: 'unassigned', allowed_action: 'grant' }
        ]
      }
    ],
    next_cursor: null,
    read_at: '2026-12-18T08:00:00Z',
    ...overrides
  };
}

function makeMockAuth(roles, orgRoles = roles, teamRoles = roles) {
  const identity = { userId: ACTOR_ID, version: 1 };
  return {
    authUser: { value: { id: ACTOR_ID, email: 'actor@example.invalid' } },
    accountContext: {
      value: {
        version: 1,
        user_id: ACTOR_ID,
        roles,
        organizations: [{ id: ORG_A, name: 'Swallows Baseball Club', roles: orgRoles }],
        teams: [
          { id: TEAM_U12, organization_id: ORG_A, name: 'Swallows U12', roles: teamRoles },
          { id: TEAM_U10, organization_id: ORG_A, name: 'Swallows U10', roles: teamRoles }
        ]
      }
    },
    captureIdentity: () => identity,
    isCurrentIdentity: id => id === identity
  };
}

test('validateStaffDirectory accepts strict schema v1 and rejects malformed or mismatched org responses', async t => {
  const h = await harness(t, null);
  const { validateStaffDirectory } = h.module('js/managedStaffService.js');
  const valid = validateStaffDirectory(sampleDirectory(), ORG_A);
  assert.equal(valid.members.length, 2);
  assert.equal(valid.teams.length, 2);
  assert.throws(() => validateStaffDirectory(sampleDirectory({ schema_version: 2 }), ORG_A));
  assert.throws(() => validateStaffDirectory(sampleDirectory({ organization_id: TEAM_U12 }), ORG_A));
  assert.throws(() => validateStaffDirectory(sampleDirectory({ scope: 'broad_profiles' }), ORG_A));
  assert.throws(() => validateStaffDirectory(sampleDirectory({
    members: [{ id: STAFF_1, name: 'X', assignments: [{ team_id: TEAM_U12, role: 'club_admin', state: 'assigned', allowed_action: 'revoke' }] }]
  }), ORG_A));
});

test('createManagedStaffService enforces ADMIN-02 & Team Settings boundaries client-side while using server RPCs', async t => {
  const h = await harness(t, null);
  const { createManagedStaffService } = h.module('js/managedStaffService.js');
  const calls = [];
  const client = {
    rpc(name, args) {
      calls.push({ name, args });
      if (name === 'sdl_v5_staff_directory') return Promise.resolve({ data: sampleDirectory(), error: null });
      return Promise.resolve({ data: null, error: null });
    }
  };

  // Club Admin: can list club-wide, grant/revoke manager & coach, and archive team.
  const caService = createManagedStaffService({ auth: makeMockAuth(['club_admin']), client });
  const dir = await caService.listStaffDirectory({ role: 'club_admin', organizationId: ORG_A, teamId: null });
  assert.equal(dir.members.length, 2);
  assert.equal(calls.at(-1).name, 'sdl_v5_staff_directory');
  assert.equal(calls.at(-1).args.p_team, null);

  await caService.setStaffRole({
    role: 'club_admin', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: STAFF_1, targetRole: 'manager', grant: true, reason: 'Spring manager assignment'
  });
  assert.equal(calls.at(-1).name, 'sdl_v5_set_staff');
  assert.deepEqual({ ...calls.at(-1).args }, {
    p_scope: TEAM_U12, p_target: STAFF_1, p_role: 'manager', p_grant: true, p_reason: 'Spring manager assignment'
  });

  // Self-delegation & club_admin grant are rejected before RPC.
  await assert.rejects(() => caService.setStaffRole({
    role: 'club_admin', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: ACTOR_ID, targetRole: 'coach', grant: true, reason: 'Self grant attempt'
  }), err => err.status === 403);
  await assert.rejects(() => caService.setStaffRole({
    role: 'club_admin', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: STAFF_1, targetRole: 'club_admin', grant: true, reason: 'Promotion attempt'
  }), err => err.status === 400);

  // Team Manager: must supply teamId, can grant coach, cannot grant manager or archive team.
  const tmService = createManagedStaffService({ auth: makeMockAuth(['manager']), client });
  await assert.rejects(() => tmService.listStaffDirectory({ role: 'manager', organizationId: ORG_A, teamId: null }), err => err.status === 403);
  await assert.rejects(() => tmService.setStaffRole({
    role: 'manager', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: STAFF_1, targetRole: 'manager', grant: true, reason: 'Manager attempt'
  }), err => err.status === 403);
  await tmService.setStaffRole({
    role: 'manager', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: STAFF_1, targetRole: 'coach', grant: true, reason: 'Assigned U12 coach'
  });
  assert.equal(calls.at(-1).name, 'sdl_v5_set_staff');

  await assert.rejects(() => tmService.updateTeamSettings({
    role: 'manager', organizationId: ORG_A, teamId: TEAM_U12,
    name: 'Swallows U12', archive: true, reason: 'Manager archive attempt'
  }), err => err.status === 403);
  await tmService.updateTeamSettings({
    role: 'manager', organizationId: ORG_A, teamId: TEAM_U12,
    name: 'Swallows U12 Gold', archive: false, reason: 'Fall division name'
  });
  assert.equal(calls.at(-1).name, 'sdl_v5_team_settings');
  assert.equal(calls.at(-1).args.p_archive, false);

  // PT409 conflict maps cleanly to HTTP 409.
  const conflictClient = {
    rpc: () => Promise.resolve({ data: null, error: { code: 'PT409', message: 'Dormant staff assignment requires review' } })
  };
  const conflictService = createManagedStaffService({ auth: makeMockAuth(['club_admin']), client: conflictClient });
  await assert.rejects(() => conflictService.setStaffRole({
    role: 'club_admin', organizationId: ORG_A, teamId: TEAM_U12,
    targetUserId: STAFF_2, targetRole: 'coach', grant: true, reason: 'Retry dormant'
  }), err => err.status === 409 && /review/i.test(err.message));
});

const runtime = process.env.SDL004_VUE_RUNTIME;
test('Club Admin and Team Manager workspaces render Team Hub, Staff delegation, Team Settings, and clear state on switch', { skip: !runtime }, async t => {
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null };
  t.after(() => { if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc; });
  const Vue = await import(pathToFileURL(runtime).href);
  const { compile } = createRequire(runtime)('@vue/compiler-dom');
  const h = await harness(t, null);
  const makeRender = template => {
    const render = new Function('Vue', compile(template, { hoistStatic: false }).code)(Vue);
    render._rc = true;
    return render;
  };
  const compiled = new Set();
  const compileRecursive = component => {
    if (!component || compiled.has(component)) return;
    compiled.add(component);
    for (const child of Object.values(component.components || {})) compileRecursive(child);
    if (component.template) component.render = makeRender(component.template);
  };
  for (const component of Object.values(h.options.components)) compileRecursive(component);
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const template = html.slice(html.indexOf('  <div id="app"'), html.indexOf('  <!-- Root Application Entry Module -->'));
  const node = (type, text = '') => ({ type, text, children: [], props: {}, parent: null, tagName: type.toUpperCase(), addEventListener() {}, removeEventListener() {},
    get options() { return this.children; } });
  const renderer = Vue.createRenderer({
    createElement: type => node(type), createText: text => node('text', text), createComment: text => node('comment', text),
    setText: (n, text) => { n.text = text; }, setElementText: (n, text) => { n.text = text; n.children = []; },
    parentNode: n => n.parent, nextSibling: n => n.parent?.children[n.parent.children.indexOf(n) + 1] ?? null,
    patchProp: (n, key, _old, value) => { n.props[key] = value; },
    insert(n, parent, anchor = null) {
      if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1);
      const i = anchor ? parent.children.indexOf(anchor) : -1;
      parent.children.splice(i < 0 ? parent.children.length : i, 0, n); n.parent = parent;
    },
    remove(n) { if (n.parent) n.parent.children.splice(n.parent.children.indexOf(n), 1); n.parent = null; }
  });
  const warnings = [], errors = [];
  const app = renderer.createApp({ components: h.options.components, setup: () => h.app, render: makeRender(template) });
  app.config.warnHandler = message => warnings.push(message);
  app.config.errorHandler = error => errors.push(error);
  const host = node('root'); app.mount(host); t.after(() => app.unmount());
  const elements = n => [n, ...n.children.flatMap(elements)];
  const flatten = n => `${n.text} ${n.children.map(flatten).join(' ')}`;
  const findButton = text => elements(host).find(n => n.type === 'button' && flatten(n).includes(text));

  h.loginUser = user(ACTOR_ID);
  h.rows.sdl_v5_account_context = {
    version: 1,
    user_id: ACTOR_ID,
    roles: ['club_admin', 'manager'],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    organizations: [{ id: ORG_A, name: 'Swallows Baseball Club', roles: ['club_admin', 'manager'] }],
    teams: [
      { id: TEAM_U12, organization_id: ORG_A, name: 'Swallows U12', roles: ['club_admin', 'manager'] },
      { id: TEAM_U10, organization_id: ORG_A, name: 'Swallows U10', roles: ['club_admin'] }
    ],
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.sdl_v5_authorized_roster = {
    version: 1,
    role: 'club_admin',
    rows: [{ id: PLAYER_1, organization_id: ORG_A, team_ids: [TEAM_U12], team_name: 'Swallows U12', preferred_name: 'Ethan Chen', jersey: '12', position: 'P/OF', throws: 'R', bats: 'R' }],
    next_after: null
  };
  h.rows.sdl_v5_staff_directory = sampleDirectory();

  await h.app.signInAndLoad();
  await Vue.nextTick();

  // 1. Club Admin Home Dashboard: quick actions & team jump cards, no roster leak.
  assert.match(flatten(host), /Club Admin Dashboard/);
  assert.match(flatten(host), /Staff & roles/);
  assert.match(flatten(host), /Guardian invites/);
  assert.match(flatten(host), /Player photos/);
  assert.match(flatten(host), /Swallows U12/);
  assert.match(flatten(host), /Swallows U10/);
  assert.doesNotMatch(flatten(host), /Ethan Chen|Register player/);

  // 2. Open Staff & roles from Home -> switches to Team tab & Staff section and loads directory.
  findButton('Staff & roles').props.onClick();
  await until(() => /Kenji Tanaka/.test(flatten(host)));
  assert.equal(h.app.activeTab.value, 'team');
  assert.equal(h.app.managedTeamSection.value, 'staff');
  assert.match(flatten(host), /Assign Team Managers & Coaches/);
  assert.match(flatten(host), /Coach · Swallows U12/);
  assert.match(flatten(host), /David Lau/);
  assert.match(flatten(host), /Review needed/);

  // 3. Expand Roles on Kenji Tanaka, prepare Team Manager assignment, enter reason, and confirm.
  findButton('Roles ▾').props.onClick();
  await Vue.nextTick();
  assert.match(flatten(host), /Assign Team Manager/);
  findButton('+ Assign Team Manager').props.onClick();
  await Vue.nextTick();
  assert.match(flatten(host), /Confirm role assignment/);
  h.app.managedStaffController.pendingChange.value.reason = 'Spring U12 Team Manager';
  await h.app.managedStaffController.commitStaffChange();
  await Vue.nextTick();
  const setStaffCall = h.calls.find(c => c.rpc === 'sdl_v5_set_staff');
  assert.ok(setStaffCall, 'sdl_v5_set_staff RPC was called');
  assert.equal(setStaffCall.args.p_target, STAFF_1);
  assert.equal(setStaffCall.args.p_role, 'manager');
  assert.equal(setStaffCall.args.p_grant, true);
  assert.match(flatten(host), /Kenji Tanaka assigned as Team Manager for Swallows U12/);

  // 4. Switch to Roster tab -> on-demand Manage drawer keeps card uncluttered until tapped.
  await h.app.openManagedSection('roster');
  await Vue.nextTick();
  assert.match(flatten(host), /Ethan Chen/);
  assert.doesNotMatch(flatten(host), /\+ Add to Swallows U10/);
  findButton('Manage ▾').props.onClick();
  await Vue.nextTick();
  assert.match(flatten(host), /\+ Add to Swallows U10/);
  assert.match(flatten(host), /End Swallows U12/);

  // 5. Select Swallows U12 -> Team Settings button appears -> rename team via sdl_v5_team_settings.
  await h.app.changeManagedTeam(TEAM_U12);
  await Vue.nextTick();
  findButton('Team settings').props.onClick();
  await Vue.nextTick();
  assert.match(flatten(host), /Archive this team/);
  h.app.managedStaffController.teamSettings.value.name = 'Swallows U12 Premier';
  h.app.managedStaffController.teamSettings.value.reason = '2026 division update';
  await h.app.managedStaffController.saveTeamSettings();
  await Vue.nextTick();
  const teamSettingsCall = h.calls.find(c => c.rpc === 'sdl_v5_team_settings');
  assert.ok(teamSettingsCall, 'sdl_v5_team_settings RPC was called');
  assert.equal(teamSettingsCall.args.p_name, 'Swallows U12 Premier');
  assert.equal(teamSettingsCall.args.p_archive, false);

  // 6. Switch to Team Manager workspace -> clears Club Admin staff list, shows Coaches tab & hides Archive checkbox.
  h.rows.sdl_v5_authorized_roster = {
    version: 1,
    role: 'manager',
    rows: [{ id: PLAYER_1, organization_id: ORG_A, team_ids: [TEAM_U12], team_name: 'Swallows U12', preferred_name: 'Ethan Chen', jersey: '12' }],
    next_after: null
  };
  await h.app.changeWorkspace('manager');
  await Vue.nextTick();
  assert.equal(h.app.managedStaffController.members.value.length, 0, 'Staff directory cleared on workspace switch');
  assert.match(flatten(host), /Team Manager Dashboard/);
  assert.match(flatten(host), /Team coaches/);
  assert.doesNotMatch(flatten(host), /Player photos/);

  // Open Team Settings as Manager -> Archive option must NOT render.
  await h.app.openManagedSection('roster');
  await Vue.nextTick();
  findButton('Team settings').props.onClick();
  await Vue.nextTick();
  assert.doesNotMatch(flatten(host), /Archive this team/);

  // 7. Team Manager -> Invites tab connects Send & Resend buttons to guardian-invitation-email Edge Function.
  const INVITE_ID = '88888888-8888-4888-8888-888888888888';
  const TOKEN_1 = 'a'.repeat(64);
  const TOKEN_2 = 'b'.repeat(64);
  const edgeRequests = [];
  let nextDelivery = 'accepted';
  let nextToken = TOKEN_1;
  h.fetchImpl = async (url, options) => {
    edgeRequests.push({ url, method: options.method, headers: options.headers, body: JSON.parse(options.body) });
    return new Response(JSON.stringify({
      id: INVITE_ID,
      token: nextToken,
      revision: edgeRequests.length,
      expires_at: '2026-12-25T00:00:00Z',
      delivery_status: nextDelivery
    }), { status: 200, headers: { 'content-type': 'application/json' } });
  };
  h.rows.sdl_auth_onboarding_list = [];

  // Re-login with email_confirmed_at so verifiedInvitationUser fencing is active for invitation writes.
  await h.app.signOutAndClear();
  h.loginUser = { ...user(ACTOR_ID), email_confirmed_at: '2026-12-01T00:00:00Z' };
  await h.app.signInAndLoad();
  await h.app.changeWorkspace('manager');
  await h.app.openManagedSection('invites');
  await until(() => /No invitations returned for this team/.test(flatten(host)));
  assert.match(flatten(host), /Send invitation email/);

  // Select player checkbox, fill guardian details, and submit issue -> delivery_status: accepted
  const playerCheckbox = elements(host).find(n => n.type === 'input' && n.props.type === 'checkbox' && n.props['aria-label'] === 'Select Ethan Chen');
  assert.ok(playerCheckbox, 'Player selection checkbox renders');
  playerCheckbox.props['onUpdate:modelValue']([PLAYER_1]);
  const textInputs = elements(host).filter(n => n.type === 'input' && n.props.autocomplete === 'off');
  textInputs[0].props['onUpdate:modelValue']('Amy Chen');
  textInputs[1].props['onUpdate:modelValue']('amy.chen@example.invalid');
  await Vue.nextTick();

  const inviteForm = elements(host).find(n => n.type === 'form' && flatten(n).includes('Send invitation email'));
  await inviteForm.props.onSubmit({ preventDefault() {} });
  await until(() => /Invitation email accepted for delivery/.test(flatten(host)));
  assert.equal(edgeRequests.length, 1);
  assert.equal(edgeRequests[0].url, 'https://wvurolqbjhuckkkjiiiv.supabase.co/functions/v1/guardian-invitation-email');
  assert.equal(edgeRequests[0].body.action, 'issue');
  assert.equal(edgeRequests[0].body.email, 'amy.chen@example.invalid');
  const linkInput = () => elements(host).find(n => n.type === 'input' && n.props['aria-label'] === 'Private invitation link');
  assert.equal(linkInput().props.value, 'https://sdl-ux-live.pages.dev/#guardian-invite=' + TOKEN_1);

  // Refresh invitations -> Resend invitation email with simulated provider failure -> retains manual link fallback, no auto-retry!
  h.rows.sdl_auth_onboarding_list = [{
    id: INVITE_ID, status: 'pending', revision: 1, name: 'Amy Chen', email: 'amy.chen@example.invalid',
    relationship: 'parent', expires_at: '2026-12-25', players: [{ id: PLAYER_1, name: 'Ethan Chen', jersey: '12' }]
  }];
  findButton('Refresh invitations').props.onClick();
  await until(() => /Resend invitation email/.test(flatten(host)));
  nextDelivery = 'failed';
  nextToken = TOKEN_2;
  findButton('Resend invitation email').props.onClick();
  await Vue.nextTick();
  findButton('Confirm change').props.onClick();
  await until(() => /Automatic email delivery failed/.test(flatten(host)));
  assert.equal(edgeRequests.length, 2, 'No automatic retry on failed delivery');
  assert.deepEqual({ ...edgeRequests[1].body }, { action: 'resend', invitation_id: INVITE_ID, revision: 1 });
  assert.equal(linkInput().props.value, 'https://sdl-ux-live.pages.dev/#guardian-invite=' + TOKEN_2);

  // Sign out clears everything.
  await h.app.signOutAndClear();
  await Vue.nextTick();
  assert.equal(h.app.managedStaffController.members.value.length, 0);
  assert.doesNotMatch(flatten(host), /Kenji Tanaka|Ethan Chen/);
  assert.equal(errors.length, 0, errors.map(String).join('\n'));
  assert.equal(warnings.length, 0, warnings.join('\n'));
});
