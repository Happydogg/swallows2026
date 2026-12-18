// Comprehensive component, workflow & security-boundary tests for SDL-004 Club Self-Service:
// P0 ADMIN-02 & Team Settings reconciliation + P1 Create Team + P1 Invite Staff & History.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import { harness, user, deferred, until } from '../helpers/appHarness.mjs';

const ORG_A = '11111111-1111-4111-8111-111111111111';
const TEAM_A1 = '22222222-2222-4222-8222-222222222222';
const TEAM_NEW = '33333333-3333-4333-8333-333333333333';
const ACTOR_CA = '44444444-4444-4444-8444-444444444444';
const ACTOR_TM = '55555555-5555-4555-8555-555555555555';
const INV_1 = '66666666-6666-4666-8666-666666666666';
const INV_2 = '77777777-7777-4777-8777-777777777777';
const INV_OTHER = '88888888-8888-4888-8888-888888888888';
const TOKEN_1 = 'a'.repeat(64);
const TOKEN_2 = 'b'.repeat(64);

test('useClubAdministration schema validators reject out-of-scope orgs, invalid statuses, and malformed private links', () => {
  const source = fs.readFileSync(new URL('../../composables/useClubAdministration.js', import.meta.url), 'utf8')
    .replace(/^import .*$/gm, '')
    .replace(/^export /gm, '');
  const { validateCreateTeamResponse, validateStaffInvitationList, validateStaffInviteReceipt } = runInNewContext(
    `const staffRecipientOrigin='https://sdl004-staff.sdl-ux-preview.pages.dev';\n${source}\n;({validateCreateTeamResponse,validateStaffInvitationList,validateStaffInviteReceipt})`,
    {}
  );
  const created = validateCreateTeamResponse({
    schema_version: 1, created: false,
    team: { id: TEAM_NEW, organization_id: ORG_A, name: ' U14 ', slug: 'u14', status: 'active' }
  }, ORG_A);
  assert.equal(created.created, false);
  assert.equal(created.team.name, 'U14');
  assert.throws(() => validateCreateTeamResponse({
    schema_version: 1, created: true,
    team: { id: TEAM_NEW, organization_id: TEAM_A1, name: 'U14', slug: 'u14', status: 'active' }
  }, ORG_A));

  const list = validateStaffInvitationList({
    schema_version: 1, organization_id: ORG_A, next_cursor: null,
    invitations: [{ id: INV_1, revision: 1, created_at: '', expires_at: '', email: 'a@b.co', own_invitation: true, status: 'invalidated', assignments: [{ team_id: TEAM_A1, name: 'A1', role: 'coach' }] }]
  }, ORG_A);
  assert.equal(list.invitations[0].status, 'invalidated');
  assert.throws(() => validateStaffInvitationList({
    schema_version: 1, organization_id: TEAM_A1, invitations: [], next_cursor: null
  }, ORG_A));
  assert.throws(() => validateStaffInvitationList({
    schema_version: 1, organization_id: ORG_A, next_cursor: null,
    invitations: [{ id: INV_1, revision: 1, email: 'a@b.co', own_invitation: true, status: 'bogus', assignments: [] }]
  }, ORG_A));

  const priv = validateStaffInviteReceipt({
    id: INV_1, revision: 1, expires_at: '2026-12-21', privateLink: 'https://sdl004-staff.sdl-ux-preview.pages.dev/#staff-invite=' + TOKEN_1
  }, 'private', 'a@b.co');
  assert.equal(priv.email, 'a@b.co');
  assert.throws(() => validateStaffInviteReceipt({
    id: INV_1, revision: 1, privateLink: 'https://evil.invalid/#staff-invite=' + TOKEN_1
  }, 'private', 'a@b.co'));
  assert.throws(() => validateStaffInviteReceipt({
    id: INV_1, revision: 1, delivery_status: 'unknown'
  }, 'email', 'a@b.co'));
});

const runtime = process.env.SDL004_VUE_RUNTIME;

async function mountFullApp(t, h) {
  const prevDoc = globalThis.document;
  globalThis.document = { activeElement: null };
  t.after(() => { if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc; });

  const Vue = await import(pathToFileURL(runtime).href);
  const { compile } = createRequire(runtime)('@vue/compiler-dom');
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
  const html = fs.readFileSync(new URL('../../index.html', import.meta.url), 'utf8');
  const template = html.slice(html.indexOf('  <div id="app"'), html.indexOf('  <!-- Root Application Entry Module -->'));
  const node = (type, text = '') => ({
    type, text, children: [], props: {}, parent: null, tagName: type.toUpperCase(),
    addEventListener() {}, removeEventListener() {},
    get options() { return this.children; }
  });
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
  app.config.warnHandler = msg => warnings.push(msg);
  app.config.errorHandler = err => errors.push(err);
  const host = node('root');
  app.mount(host);
  t.after(() => app.unmount());
  const elements = n => [n, ...n.children.flatMap(elements)];
  const flatten = n => `${n.text} ${n.children.map(flatten).join(' ')}`;
  const findButton = text => elements(host).find(n => n.type === 'button' && flatten(n).includes(text));
  return { Vue, host, elements, flatten, findButton, warnings, errors };
}

test('Club Admin Create Team: zero-team club, duplicate 409 preserves form, uncertain retry reuses requestId, reload selects team', { skip: !runtime }, async t => {
  const h = await harness(t, null);
  const { Vue, host, flatten, findButton, warnings, errors } = await mountFullApp(t, h);

  // Start with a Club Admin whose club has ZERO teams
  h.loginUser = user(ACTOR_CA);
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: ACTOR_CA, roles: ['club_admin'],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    organizations: [{ id: ORG_A, name: 'Club Zero', roles: ['club_admin'] }],
    teams: [],
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.sdl_v5_authorized_roster = { version: 1, role: 'club_admin', rows: [], next_after: null };
  h.rows.sdl_v5_staff_directory = { schema_version: 1, organization_id: ORG_A, scope: 'staff_roles_only', teams: [], members: [], next_cursor: null };
  h.rows.sdl_v5_staff_invite_list = { schema_version: 1, organization_id: ORG_A, invitations: [], next_cursor: null };

  await h.app.signInAndLoad();
  await Vue.nextTick();
  assert.match(flatten(host), /Club Admin Dashboard/);
  assert.ok(findButton('Create team'), 'Create team button is available even with 0 teams');

  // Open Create team on Home, reject control character in name
  findButton('Create team').props.onClick();
  await Vue.nextTick();
  const ctrl = h.app.clubAdminController;
  ctrl.createTeamForm.value.name = 'Bad\u0007Name';
  ctrl.createTeamForm.value.reason = 'Spring setup';
  assert.equal(await ctrl.submitCreateTeam(), false);
  assert.match(ctrl.createTeamError.value, /control characters/i);

  // 1. Uncertain 503 failure keeps form AND reuses exact same requestId on deliberate retry
  ctrl.createTeamForm.value.name = '  Swallows U14  ';
  ctrl.createTeamForm.value.reason = '  Spring U14 team  ';
  h.queue('sdl_v5_create_team', { data: null, error: { code: 'PT503', message: 'timeout' } });
  assert.equal(await ctrl.submitCreateTeam(), false);
  const firstCall = h.calls.filter(c => c.rpc === 'sdl_v5_create_team').at(-1);
  assert.equal(firstCall.args.p_name, 'Swallows U14');
  assert.equal(firstCall.args.p_reason, 'Spring U14 team');

  // Duplicate 409 conflict preserves form and clears requestId for next edited submission
  h.queue('sdl_v5_create_team', { data: null, error: { code: 'PT409', message: 'duplicate' } });
  assert.equal(await ctrl.submitCreateTeam(), false);
  const retrySamePayload = h.calls.filter(c => c.rpc === 'sdl_v5_create_team').at(-1);
  assert.equal(retrySamePayload.args.p_request, firstCall.args.p_request, 'Deliberate retry of uncertain payload reuses exact requestId');
  assert.equal(ctrl.createTeamForm.value.name, '  Swallows U14  ', 'Duplicate 409 preserves form');
  assert.match(ctrl.createTeamError.value, /already exists/i);

  // Edit name -> fresh requestId generated -> succeeds -> reloads memberships & selects new team!
  ctrl.createTeamForm.value.name = 'Swallows U14 Gold';
  h.rows.sdl_v5_create_team = {
    schema_version: 1, created: true,
    team: { id: TEAM_NEW, organization_id: ORG_A, name: 'Swallows U14 Gold', slug: 'swallows-u14-gold', status: 'active' }
  };
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: ACTOR_CA, roles: ['club_admin'],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    organizations: [{ id: ORG_A, name: 'Club Zero', roles: ['club_admin'] }],
    teams: [{ id: TEAM_NEW, organization_id: ORG_A, name: 'Swallows U14 Gold', roles: ['club_admin'] }],
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.sdl_v5_staff_directory = {
    schema_version: 1, organization_id: ORG_A, scope: 'staff_roles_only',
    teams: [{ id: TEAM_NEW, name: 'Swallows U14 Gold' }], members: [], next_cursor: null
  };

  assert.equal(await ctrl.submitCreateTeam(), true);
  await Vue.nextTick();
  const thirdCall = h.calls.filter(c => c.rpc === 'sdl_v5_create_team').at(-1);
  assert.notEqual(thirdCall.args.p_request, firstCall.args.p_request, 'Edited payload uses a fresh requestId');
  assert.equal(h.app.workspaceMode.value, 'admin');
  assert.equal(h.app.activeTab.value, 'team');
  assert.equal(h.app.managedRosterController.teamId.value, TEAM_NEW, 'Newly created team is selected automatically');
  assert.match(flatten(host), /Team created/);
  assert.match(flatten(host), /Assign existing staff/);
  assert.match(flatten(host), /Invite staff/);

  // Clicking Invite staff from post-creation banner opens Staff tab + preselects the new team
  findButton('Invite staff').props.onClick();
  await Vue.nextTick();
  assert.equal(h.app.managedTeamSection.value, 'staff');
  assert.equal(ctrl.inviteOpen.value, true);
  assert.equal(ctrl.inviteForm.value.assignments[0].team_id, TEAM_NEW);

  // Archive requires separate archiveConfirmed checkbox before submitting
  h.app.managedStaffController.openTeamSettings({ id: TEAM_NEW });
  h.app.managedStaffController.teamSettings.value.archive = true;
  h.app.managedStaffController.teamSettings.value.reason = 'Clean up disposable team';
  assert.equal(await h.app.managedStaffController.saveTeamSettings(), false, 'Archive blocked without separate confirmation');
  assert.match(h.app.managedStaffController.teamSettingsError.value, /confirm/i);
  h.app.managedStaffController.teamSettings.value.archiveConfirmed = true;
  h.rows.sdl_v5_account_context.teams = [];
  assert.equal(await h.app.managedStaffController.saveTeamSettings(), true);
  await Vue.nextTick();
  assert.equal(h.app.workspaceMode.value, 'admin', 'Club Admin stays in Club Admin workspace after Team Settings save');
  assert.equal(h.app.activeTab.value, 'team');

  assert.equal(errors.length, 0, errors.map(String).join('\n'));
  assert.equal(warnings.length, 0, warnings.join('\n'));
});

test('Invite Staff, History, Replace, Revoke, Provider Failure, Dual-Role Routing, Manager-Only Scope & Mid-Request Scope Change', { skip: !runtime }, async t => {
  const h = await harness(t, null);
  const { Vue, host, flatten, findButton, warnings, errors } = await mountFullApp(t, h);

  // 1. 4-role account in Manager mode -> routes Staff Invitations to Club Admin workspace (no admin leak in Manager mode)
  h.loginUser = { ...user(ACTOR_CA), email: 'fourrole@example.invalid' };
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: ACTOR_CA, roles: ['club_admin', 'manager', 'coach', 'guardian'],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    organizations: [{ id: ORG_A, name: 'Swallows Club', roles: ['club_admin', 'manager', 'coach'] }],
    teams: [
      { id: TEAM_A1, organization_id: ORG_A, name: 'Team A1', roles: ['club_admin', 'manager', 'coach'] },
      { id: TEAM_NEW, organization_id: ORG_A, name: 'Team A2', roles: ['club_admin'] }
    ],
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.sdl_v5_authorized_roster = { version: 1, role: 'manager', rows: [], next_after: null };
  h.rows.sdl_v5_staff_directory = {
    schema_version: 1, organization_id: ORG_A, scope: 'staff_roles_only',
    teams: [{ id: TEAM_A1, name: 'Team A1' }], members: [], next_cursor: null
  };
  h.rows.sdl_v5_staff_invite_list = {
    schema_version: 1, organization_id: ORG_A, next_cursor: INV_2,
    invitations: [
      { id: INV_1, revision: 1, created_at: '2026-12-18T00:00:00Z', expires_at: '2026-12-21T00:00:00Z', email: 'newcoach@example.invalid', own_invitation: true, status: 'pending', assignments: [{ team_id: TEAM_A1, name: 'Team A1', role: 'coach' }] },
      { id: INV_OTHER, revision: 1, created_at: '2026-12-18T00:00:00Z', expires_at: '2026-12-21T00:00:00Z', email: 'otheradmin@example.invalid', own_invitation: false, status: 'pending', assignments: [{ team_id: TEAM_A1, name: 'Team A1', role: 'manager' }] },
      { id: INV_2, revision: 2, created_at: '2026-12-17T00:00:00Z', expires_at: '2026-12-20T00:00:00Z', email: 'accepted@example.invalid', own_invitation: true, status: 'accepted', assignments: [{ team_id: TEAM_NEW, name: 'Team A2', role: 'coach' }] }
    ]
  };

  await h.app.signInAndLoad();
  await h.app.changeWorkspace('manager');
  await h.app.openManagedSection('staff');
  await Vue.nextTick();
  assert.match(flatten(host), /Manage staff invitations in Club Admin/);
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_v5_staff_invite_list').length, 0, 'Manager who is also Club Admin does not list admin invitations in Manager mode');

  // Switch to Club Admin workspace via routing button -> loads invitation history!
  await findButton('Switch to Club Admin workspace').props.onClick();
  await until(() => /newcoach@example\.invalid/.test(flatten(host)));
  assert.equal(h.app.workspaceMode.value, 'admin');
  assert.match(flatten(host), /Load more invitations/);
  assert.match(flatten(host), /Issued by another administrator/);
  assert.equal(h.app.clubAdminController.canReplaceInvitation(h.app.clubAdminController.invitations.value[0]), true);
  assert.equal(h.app.clubAdminController.canReplaceInvitation(h.app.clubAdminController.invitations.value[1]), false, 'Cannot replace another issuer invitation');
  assert.equal(h.app.clubAdminController.canRevokeInvitation(h.app.clubAdminController.invitations.value[1]), true, 'Club Admin can revoke another admin pending invitation');

  // 2. Club Admin multi-team Private Link invitation + memory-only cleanup
  const ctrl = h.app.clubAdminController;
  ctrl.openInviteForm();
  ctrl.inviteForm.value.email = 'fourrole@example.invalid';
  if (!ctrl.hasInviteAssignment(TEAM_A1, 'coach')) ctrl.toggleInviteAssignment(TEAM_A1, 'coach');
  ctrl.inviteForm.value.reason = 'Self test';
  assert.equal(ctrl.reviewInvite(), false, 'Self-invitation rejected');

  ctrl.inviteForm.value.email = 'newstaff@example.invalid';
  if (!ctrl.hasInviteAssignment(TEAM_NEW, 'manager')) ctrl.toggleInviteAssignment(TEAM_NEW, 'manager');
  ctrl.inviteForm.value.mode = 'private';
  ctrl.inviteForm.value.reason = 'Dual team onboarding';
  assert.equal(ctrl.reviewInvite(), true);
  await Vue.nextTick();
  assert.match(flatten(host), /Review & confirm staff invitation/);

  h.rows.sdl_v5_staff_invite_issue = { id: INV_1, schema_version: 1, status: 'pending', email: 'newstaff@example.invalid', token: TOKEN_1, revision: 1, expires_at: '2026-12-21T00:00:00Z', assignment_count: 2 };
  assert.equal(await ctrl.confirmInvite(), true);
  await Vue.nextTick();
  assert.equal(ctrl.issuedReceipt.value.privateLink, 'https://sdl004-staff.sdl-ux-preview.pages.dev/#staff-invite=' + TOKEN_1);
  assert.match(flatten(host), /Private staff invitation link ready/);
  ctrl.clearReceipt();
  assert.equal(ctrl.issuedReceipt.value, null);

  // 3. Club Admin Email mode with provider delivery_status: failed -> no auto-resend, explicit Replace works!
  ctrl.openInviteForm();
  ctrl.inviteForm.value.email = 'mailtest@example.invalid';
  if (!ctrl.hasInviteAssignment(TEAM_A1, 'coach')) ctrl.toggleInviteAssignment(TEAM_A1, 'coach');
  ctrl.inviteForm.value.mode = 'email';
  ctrl.inviteForm.value.reason = 'Email test';
  assert.equal(ctrl.reviewInvite(), true);
  h.rows['staff-invitation-email'] = { id: INV_1, revision: 1, expires_at: '2026-12-21T00:00:00Z', delivery_status: 'failed' };
  const beforeIssueRpcs = h.calls.filter(c => c.rpc === 'sdl_v5_staff_invite_issue').length;
  assert.equal(await ctrl.confirmInvite(), true);
  await Vue.nextTick();
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_v5_staff_invite_issue').length, beforeIssueRpcs, 'Email mode never calls direct issue RPC');
  assert.equal(h.calls.filter(c => c.fn === 'staff-invitation-email').length, 1, 'No automatic resend on provider failure');
  assert.match(flatten(host), /email delivery failed/i);

  // Wait for list reload then Replace with private link (stale revision 409 first, then success)
  await until(() => ctrl.listLoaded.value);
  assert.equal(ctrl.startInvitationAction('replace', ctrl.invitations.value[0]), true);
  ctrl.pendingAction.value.mode = 'private';
  ctrl.pendingAction.value.reason = 'Switch to private link';
  h.queue('sdl_v5_staff_invite_rotate', { data: null, error: { code: 'PT409', message: 'stale revision' } });
  assert.equal(await ctrl.commitInvitationAction(), false);
  assert.match(ctrl.actionError.value, /changed/i);

  await until(() => ctrl.listLoaded.value);
  assert.equal(ctrl.startInvitationAction('replace', ctrl.invitations.value[0]), true);
  ctrl.pendingAction.value.mode = 'private';
  ctrl.pendingAction.value.reason = 'Second replace attempt';
  h.rows.sdl_v5_staff_invite_rotate = { id: INV_1, revision: 2, schema_version: 1, token: TOKEN_2, email: 'newcoach@example.invalid', expires_at: '2026-12-21T00:00:00Z', status: 'pending' };
  assert.equal(await ctrl.commitInvitationAction(), true);
  assert.equal(ctrl.issuedReceipt.value.privateLink, 'https://sdl004-staff.sdl-ux-preview.pages.dev/#staff-invite=' + TOKEN_2);

  // Revoke pending invitation
  await until(() => ctrl.listLoaded.value);
  assert.equal(ctrl.startInvitationAction('revoke', ctrl.invitations.value[0]), true);
  ctrl.pendingAction.value.reason = 'No longer needed';
  h.rows.sdl_v5_staff_invite_revoke = { id: INV_1, revision: 1, schema_version: 1, status: 'revoked' };
  assert.equal(await ctrl.commitInvitationAction(), true);
  assert.match(ctrl.actionNotice.value, /revoked/i);

  // 4. Mid-request scope change discards late private link!
  ctrl.openInviteForm();
  ctrl.inviteForm.value.email = 'late@example.invalid';
  if (!ctrl.hasInviteAssignment(TEAM_A1, 'coach')) ctrl.toggleInviteAssignment(TEAM_A1, 'coach');
  ctrl.inviteForm.value.mode = 'private';
  ctrl.inviteForm.value.reason = 'Race test';
  assert.equal(ctrl.reviewInvite(), true);
  const delayed = deferred();
  h.queue('sdl_v5_staff_invite_issue', delayed.promise);
  const pendingInvite = ctrl.confirmInvite();
  await h.app.changeManagedTeam(TEAM_NEW); // scope changes mid-request!
  delayed.resolve({ data: { id: INV_1, schema_version: 1, status: 'pending', email: 'late@example.invalid', token: TOKEN_1, revision: 1, expires_at: '2026-12-21T00:00:00Z' }, error: null });
  assert.equal(await pendingInvite, false);
  assert.equal(ctrl.issuedReceipt.value, null, 'Late private link discarded after scope change');

  // 5. Manager-only account (separate from 4-role account): Coach-only invite, no Create team, no Manager role
  await h.app.signOutAndClear();
  h.loginUser = { ...user(ACTOR_TM), email: 'manageronly@example.invalid' };
  h.rows.sdl_v5_account_context = {
    version: 1, user_id: ACTOR_TM, roles: ['manager'],
    direct_memberships: { organizations: [], teams: [], guardian_links: 0 },
    organizations: [{ id: ORG_A, name: 'Swallows Club', roles: ['manager'] }],
    teams: [{ id: TEAM_A1, organization_id: ORG_A, name: 'Team A1', roles: ['manager'] }],
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.sdl_v5_authorized_roster = { version: 1, role: 'manager', rows: [], next_after: null };
  h.rows.sdl_v5_staff_invite_list = { schema_version: 1, organization_id: ORG_A, invitations: [], next_cursor: null };
  await h.app.signInAndLoad();
  await Vue.nextTick();
  assert.equal(ctrl.canCreateTeam.value, false, 'Manager-only account cannot create teams');
  assert.doesNotMatch(flatten(host), /Create team/);
  await h.app.openManagedSection('staff');
  await until(() => ctrl.listLoaded.value);
  assert.equal(ctrl.managerAlsoClubAdmin.value, false);
  assert.deepEqual([...ctrl.allowedInviteRoles.value], ['coach'], 'Manager-only account can invite Coach only');
  assert.match(flatten(host), /Existing Sideline Diary users as Coaches/i);

  await h.app.signOutAndClear();
  assert.equal(ctrl.invitations.value.length, 0);
  assert.equal(ctrl.issuedReceipt.value, null);
  assert.equal(errors.length, 0, errors.map(String).join('\n'));
  assert.equal(warnings.length, 0, warnings.join('\n'));
});
