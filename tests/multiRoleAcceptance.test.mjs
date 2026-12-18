// Phase C focused synthetic acceptance: single-identity 4-role account
// (Club Admin + Team Manager + Coach + Verified Guardian, with PA recognized but inactive).
import test from 'node:test';
import assert from 'node:assert/strict';
import { pathToFileURL } from 'node:url';
import { harness, user, until } from './helpers/appHarness.mjs';

const runtime = process.env.SDL004_VUE_RUNTIME;
const CLUB_A = '11111111-1111-4111-8111-111111111111';
const CLUB_B = '22222222-2222-4222-8222-222222222222';
const TEAM_A_U8 = '33333333-3333-4333-8333-333333333331';
const TEAM_A_U10 = '33333333-3333-4333-8333-333333333332';
const TEAM_B_U12 = '33333333-3333-4333-8333-333333333333';
const PLAYER_A_U8 = '44444444-4444-4444-8444-444444444441';
const PLAYER_A_U10 = '44444444-4444-4444-8444-444444444442';
const PLAYER_B_U12 = '44444444-4444-4444-8444-444444444443';
const CHILD_1 = '55555555-5555-4555-8555-555555555551';
const CHILD_2 = '55555555-5555-4555-8555-555555555552';
const ATHLETE_1 = '66666666-6666-4666-8666-666666666661';
const ATHLETE_2 = '66666666-6666-4666-8666-666666666662';

test('Single synthetic 4-role login exposes all four operational workspaces with strict scope and data separation', { skip: !runtime }, async t => {
  const Vue = await import(pathToFileURL(runtime).href);
  const origin = Vue.ref('https://sdl-ux-live.pages.dev');
  const multiUser = user('multi-role-user');
  const h = await harness(t, null, { originRef: origin });

  h.loginUser = multiUser;
  h.rows.sdl_v5_account_context = {
    version: 1,
    user_id: multiUser.id,
    roles: ['platform_admin', 'club_admin', 'manager', 'coach', 'guardian'],
    organizations: [
      { id: CLUB_A, name: 'Swallows Club A', roles: ['club_admin', 'manager', 'coach', 'guardian'] },
      { id: CLUB_B, name: 'Harbour Club B', roles: ['coach'] }
    ],
    teams: [
      { id: TEAM_A_U8, organization_id: CLUB_A, name: 'Swallows U8', roles: ['club_admin', 'manager', 'coach', 'guardian'] },
      { id: TEAM_A_U10, organization_id: CLUB_A, name: 'Swallows U10', roles: ['club_admin', 'coach'] },
      { id: TEAM_B_U12, organization_id: CLUB_B, name: 'Harbour U12', roles: ['coach'] }
    ],
    direct_memberships: {
      organizations: [{ organization_id: CLUB_A, role: 'club_admin' }],
      teams: [
        { team_id: TEAM_A_U8, role: 'manager' },
        { team_id: TEAM_A_U8, role: 'coach' },
        { team_id: TEAM_A_U10, role: 'coach' },
        { team_id: TEAM_B_U12, role: 'coach' }
      ],
      guardian_links: 2
    },
    platform: { view: false, export: false, sensitive_write: false }
  };
  h.rows.athlete_guardians = [
    { athlete_id: ATHLETE_1, status: 'verified', relationship: 'parent' },
    { athlete_id: ATHLETE_2, status: 'verified', relationship: 'guardian' }
  ];
  h.rows.players = [
    { id: CHILD_1, athlete_id: ATHLETE_1, preferred_name: 'Family Child One', jersey: '11', position: 'P', throws: 'R', bats: 'R' },
    { id: CHILD_2, athlete_id: ATHLETE_2, preferred_name: 'Family Child Two', jersey: '22', position: 'C', throws: 'R', bats: 'L' }
  ];
  h.rows.roster = [
    { id: PLAYER_A_U8, team_id: TEAM_A_U8, team_name: 'Swallows U8', preferred_name: 'Club A U8 Player', jersey: '8' },
    { id: PLAYER_A_U10, team_id: TEAM_A_U10, team_name: 'Swallows U10', preferred_name: 'Club A U10 Player', jersey: '10' },
    { id: PLAYER_B_U12, team_id: TEAM_B_U12, team_name: 'Harbour U12', preferred_name: 'Club B U12 Player', jersey: '12' }
  ];
  h.rows.sdl_004_pilot_coach_statistics = [
    { id: 's-coach', player_id: PLAYER_A_U10, session_date: '2026-12-01', exit_velo: 66 }
  ];
  h.rows.sdl_004_player_statistics = [
    { id: 's-guardian', player_id: CHILD_1, session_date: '2026-12-01', exit_velo: 58 }
  ];

  // 1. One login exposes all 4 operational workspaces (and never Platform Admin)
  await h.app.signInAndLoad();
  await Vue.nextTick();
  assert.deepEqual([...h.app.workspaceOptions.value.map(o => o.id)], ['coach', 'family', 'admin', 'manager']);
  assert.equal(h.app.authUser.value.id, multiUser.id);
  assert.equal(h.app.workspaceMode.value, 'coach');

  // 4. Coach multi-club and multi-team scoping stays strictly isolated
  assert.equal(h.app.coachOrganizations.value.length, 2);
  assert.equal(h.app.coachTeams.value.length, 3);
  assert.equal(h.app.coachRoster.value.length, 3);

  await h.app.changeCoachOrganization(CLUB_B);
  assert.deepEqual([...h.app.coachTeams.value.map(x => x.id)], [TEAM_B_U12]);
  assert.deepEqual([...h.app.coachRoster.value.map(x => x.id)], [PLAYER_B_U12]);

  // Coach cannot select a Club A team while scoped to Club B
  await h.app.changeCoachTeam(TEAM_A_U8);
  assert.equal(h.app.coachTeamId.value, '');

  await h.app.changeCoachOrganization(CLUB_A);
  assert.deepEqual([...h.app.coachTeams.value.map(x => x.id)], [TEAM_A_U8, TEAM_A_U10]);
  await h.app.changeCoachTeam(TEAM_A_U10);
  assert.deepEqual([...h.app.coachRoster.value.map(x => x.id)], [PLAYER_A_U10]);

  // 6. Coach stats uses coach-only RPC & Videos destinations remain available
  h.app.navigateTab('stats');
  await until(() => h.app.statsBoardController.sessions.value.length === 1);
  assert.equal(h.app.statsBoardController.selectedId.value, PLAYER_A_U10);
  const lastCoachStatCall = h.calls.filter(c => c.rpc === 'sdl_004_pilot_coach_statistics').at(-1);
  assert.equal(lastCoachStatCall.args.p_player, PLAYER_A_U10);
  assert.equal(h.calls.filter(c => c.rpc === 'sdl_004_player_statistics').length, 0);

  h.app.navigateTab('videos');
  await Vue.nextTick();
  assert.ok(h.app.videoDestinations.value.some(d => d.id === 'staff'));
  assert.ok(h.app.videoDestinations.value.some(d => d.id === 'mine'));
  assert.ok(h.app.videoDestinations.value.some(d => d.id === 'review'));
  assert.ok(h.app.videoDestinations.value.some(d => d.id === 'batch'));

  // 2, 5, 7. Switch to Family without signing out -> clears coach roster/stats, loads only verified children
  await h.app.changeWorkspace('family');
  assert.equal(h.app.authUser.value.id, multiUser.id);
  assert.equal(h.app.workspaceMode.value, 'family');
  assert.equal(h.app.coachRoster.value.length, 0);
  assert.equal(h.app.statsBoardController.sessions.value.length, 0);
  assert.deepEqual([...h.app.familyPlayers.value.map(p => p.id)], [CHILD_1, CHILD_2]);

  h.app.navigateTab('stats');
  await until(() => h.app.statsBoardController.sessions.value.length === 1);
  assert.equal(h.app.statsBoardController.selectedId.value, CHILD_1);
  const lastGuardianStatCall = h.calls.filter(c => c.rpc === 'sdl_004_player_statistics').at(-1);
  assert.equal(lastGuardianStatCall.args.p_player_id, CHILD_1);

  // 2, 3, 7. Switch to Club Admin -> clears family players & stats, scoped strictly to Club A (never Club B)
  h.rows.sdl_v5_authorized_roster = {
    version: 1,
    role: 'club_admin',
    rows: [
      { id: PLAYER_A_U8, organization_id: CLUB_A, team_ids: [TEAM_A_U8], preferred_name: 'Admin A U8', jersey: '8', position: 'IF', throws: 'R', bats: 'R' },
      { id: PLAYER_A_U10, organization_id: CLUB_A, team_ids: [TEAM_A_U10], preferred_name: 'Admin A U10', jersey: '10', position: 'OF', throws: 'R', bats: 'R' }
    ],
    next_after: null
  };
  await h.app.changeWorkspace('admin');
  assert.equal(h.app.authUser.value.id, multiUser.id);
  assert.equal(h.app.workspaceMode.value, 'admin');
  assert.equal(h.app.familyPlayers.value.length, 0);
  assert.equal(h.app.statsBoardController.sessions.value.length, 0);
  assert.deepEqual([...h.app.managedRosterController.organizations.value.map(o => o.id)], [CLUB_A]);
  assert.deepEqual([...h.app.managedRosterController.rows.value.map(r => r.id)], [PLAYER_A_U8, PLAYER_A_U10]);
  const adminRpc = h.calls.filter(c => c.rpc === 'sdl_v5_authorized_roster').at(-1);
  assert.equal(adminRpc.args.p_role, 'club_admin');
  assert.equal(adminRpc.args.p_organization, CLUB_A);
  // Cannot switch Club Admin to Club B
  await h.app.changeManagedOrganization(CLUB_B);
  assert.equal(h.app.managedRosterController.organizationId.value, CLUB_A);

  // 2, 3, 7. Switch to Team Manager -> clears Club Admin U10 row, scoped strictly to Club A U8
  h.rows.sdl_v5_authorized_roster = {
    version: 1,
    role: 'manager',
    rows: [{ id: PLAYER_A_U8, organization_id: CLUB_A, team_ids: [TEAM_A_U8], preferred_name: 'Manager A U8', jersey: '8', position: 'IF', throws: 'R', bats: 'R' }],
    next_after: null
  };
  await h.app.changeWorkspace('manager');
  assert.equal(h.app.authUser.value.id, multiUser.id);
  assert.equal(h.app.workspaceMode.value, 'manager');
  assert.deepEqual([...h.app.managedRosterController.teams.value.map(x => x.id)], [TEAM_A_U8]);
  assert.deepEqual([...h.app.managedRosterController.rows.value.map(r => r.id)], [PLAYER_A_U8]);
  const managerRpc = h.calls.filter(c => c.rpc === 'sdl_v5_authorized_roster').at(-1);
  assert.equal(managerRpc.args.p_role, 'manager');
  assert.equal(managerRpc.args.p_organization, CLUB_A);
  assert.equal(managerRpc.args.p_team, TEAM_A_U8);
  assert.equal(h.app.familyPlayers.value.length, 0);
  assert.equal(h.app.coachRoster.value.length, 0);
});

test('Single-role parent account auto-selects Family workspace with no unnecessary role switcher', { skip: !runtime }, async t => {
  const parentUser = user('ordinary-parent');
  const h = await harness(t, null);
  h.loginUser = parentUser;
  h.rows.athlete_guardians = [{ athlete_id: ATHLETE_1, status: 'verified', relationship: 'parent' }];
  h.rows.players = [{ id: CHILD_1, athlete_id: ATHLETE_1, preferred_name: 'Family Child One', jersey: '11' }];
  await h.app.signInAndLoad();
  assert.deepEqual([...h.app.workspaceOptions.value.map(o => o.id)], ['family']);
  assert.equal(h.app.workspaceMode.value, 'family');
});
