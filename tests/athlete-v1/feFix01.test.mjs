import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as Vue from '../../node_modules/vue/dist/vue.cjs.js';
import { renderToString } from '../../node_modules/@vue/server-renderer/dist/server-renderer.cjs.js';

globalThis.Vue = Vue;
if (!globalThis.window) {
  globalThis.window = {
    supabase: { createClient: () => ({ rpc: async () => ({ data: null, error: { code: 'PGRST202' }, status: 404 }) }) }
  };
}

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const fixture = JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), 'gemini-v1-fixtures.json'), 'utf8'));

const { fetchGuardianRoster } = await import('../../js/accountContextService.js');
const { createAthleteHistoryService } = await import('../../js/athleteHistoryService.js');
const { createAthleteEnrollmentService } = await import('../../js/athleteEnrollmentService.js');
const { useAthleteHistory } = await import('../../composables/useAthleteHistory.js');
const { useAdditionalEnrollment } = await import('../../composables/useAdditionalEnrollment.js');
const { useProfileApproval } = await import('../../composables/useProfileApproval.js');
const { AthleteHistoryPanel } = await import('../../components/AthleteHistoryPanel.js');
const { AdditionalEnrollmentPanel } = await import('../../components/AdditionalEnrollmentPanel.js');
const { ProfileApprovalPanel } = await import('../../components/ProfileApprovalPanel.js');
const { ParentHome } = await import('../../components/ParentHome.js');

const ATHLETE_ID = '00000000-0000-4000-8000-000000000101';
const CLUB_A = '00000000-0000-4000-8000-000000000102';
const CLUB_B = '00000000-0000-4000-8000-000000000103';
const PLAYER_A = '00000000-0000-4000-8000-000000000104';
const PLAYER_B = '00000000-0000-4000-8000-000000000105';
const PLAYER_UNASSIGNED = '00000000-0000-4000-8000-000000000119';
const TEAM_A = '00000000-0000-4000-8000-000000000106';
const TEAM_B = '00000000-0000-4000-8000-000000000107';
const TEAM_COACH_ONLY = '00000000-0000-4000-8000-000000000116';
const TEAM_ACADEMY = '00000000-0000-4000-8000-000000000108';
const TRANSFER_REQ_ID = fixture.transfer.request;

function createAuthStub({ userId = fixture.account_context.user_id, roles = ['guardian'], organizations = [], teams = [] } = {}) {
  let version = 1;
  const authUser = Vue.ref({ id: userId, email: 'user@example.com' });
  const authError = Vue.ref('');
  const accountContext = Vue.ref({
    version: 1,
    user_id: userId,
    roles,
    organizations,
    teams,
    direct_memberships: { organizations: [], teams: [], guardian_links: 1 },
    platform: { view: false, export: false, sensitive_write: false }
  });
  return {
    authUser,
    authError,
    accountContext,
    captureIdentity: () => ({ version, userId: authUser.value?.id || '' }),
    isCurrentIdentity: id => Boolean(id?.userId) && id.version === version && id.userId === authUser.value?.id
  };
}

function renderSafe(component, props) {
  const warnings = [];
  const app = Vue.createSSRApp(component, props);
  app.config.warnHandler = msg => warnings.push(msg);
  return renderToString(app).then(html => ({ html, warnings }));
}

test('FE-01: Family History initializes from direct Team navigation, shortcut, and refresh recovery without stalling', async () => {
  const auth = createAuthStub({ roles: ['guardian'] });
  const calls = [];
  const client = {
    async rpc(name, args) {
      calls.push({ name, args });
      if (name === 'sdl_v5_guardian_athletes') {
        return { data: structuredClone(fixture.guardian_athletes), error: null };
      }
      if (name === 'sdl_v5_guardian_athlete_history') {
        return { data: structuredClone(fixture.history_page_one), error: null };
      }
      return { data: null, error: { code: 'PGRST202' }, status: 404 };
    }
  };
  const history = useAthleteHistory({
    auth,
    workspaceMode: Vue.ref('family'),
    enabled: true,
    service: createAthleteHistoryService({ auth, client, athleteV1Enabled: true })
  });

  // Before initialization, Refresh history button must NOT be permanently disabled because selectedAthleteId is empty
  const beforeRender = await renderSafe(AthleteHistoryPanel, { controller: history });
  assert.deepEqual(beforeRender.warnings, []);
  assert.doesNotMatch(beforeRender.html, /<button[^>]*\sdisabled(?:=|\s|>)[^>]*>\s*Refresh history\s*<\/button>/i);

  // Calling refreshHistory on an uninitialized panel loads athletes then history automatically
  const scope = Vue.effectScope();
  const vm = scope.run(() => AthleteHistoryPanel.setup({ controller: history }, { emit: () => {} }));
  await vm.refreshHistory();
  assert.equal(history.athletesLoaded.value, true);
  assert.equal(history.selectedAthleteId.value, ATHLETE_ID);
  assert.equal(history.loaded.value, true);
  assert.ok(history.items.value.length > 0);
  assert.ok(calls.some(c => c.name === 'sdl_v5_guardian_athletes'));
  assert.ok(calls.some(c => c.name === 'sdl_v5_guardian_athlete_history'));
  scope.stop();

  // Verify coordinator wires navigateTab('team') and openFamilyHistory() to ensureFamilyHistoryLoaded()
  const appSource = fs.readFileSync(path.join(repoRoot, 'js/app.js'), 'utf8');
  assert.match(appSource, /const ensureFamilyHistoryLoaded = async/);
  assert.match(appSource, /if \(tab === 'team' && workspaceMode\.value === 'family'\)[\s\S]*?ensureFamilyHistoryLoaded\(\)/);
  assert.match(appSource, /const openFamilyHistory = \(\) => \{[\s\S]*?ensureFamilyHistoryLoaded\(\)/);
});

test('FE-02 & UX-01: Transfer initiation UI calls sdl_v5_request_transfer and sets workspace-appropriate default approval actor', async () => {
  const auth = createAuthStub({
    roles: ['club_admin', 'guardian'],
    organizations: [{ id: CLUB_A, name: 'Club A', roles: ['club_admin'] }],
    teams: [
      { id: TEAM_A, organization_id: CLUB_A, name: 'Team A1', roles: ['club_admin'] },
      { id: TEAM_B, organization_id: CLUB_A, name: 'Team A2', roles: ['club_admin'] }
    ]
  });
  const rpcCalls = [];
  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'sdl_v5_request_transfer') return { data: TRANSFER_REQ_ID, error: null };
      if (name === 'sdl_v5_approve_transfer') return { data: true, error: null };
      return { data: null, error: null };
    }
  };
  const service = createAthleteEnrollmentService({ auth, client, athleteV1Enabled: true });
  const ctrl = useAdditionalEnrollment({ auth, enabled: true, service });

  const adminTeams = [
    { id: TEAM_A, organization_id: CLUB_A, name: 'Team A1' },
    { id: TEAM_B, organization_id: CLUB_A, name: 'Team A2' }
  ];
  const rosterRows = [
    { id: PLAYER_A, preferred_name: 'Riley Example', organization_id: CLUB_A, team_ids: [TEAM_A], team_name: 'Team A1' },
    { id: PLAYER_UNASSIGNED, preferred_name: 'Unassigned Athlete', organization_id: CLUB_A, team_ids: [], team_name: '' }
  ];

  // Admin workspace: default transfer approval actor is 'destination', NOT 'guardian'
  const adminProps = Vue.reactive({
    controller: Vue.markRaw(ctrl),
    mode: 'admin',
    sourcePlayers: [],
    sourceTeams: [],
    destinationTeams: adminTeams,
    transferPlayers: rosterRows,
    transferFromTeams: adminTeams
  });
  const adminScope = Vue.effectScope();
  const adminVm = adminScope.run(() => AdditionalEnrollmentPanel.setup(adminProps));
  assert.equal(ctrl.transferApprovalForm.value.asRole, 'destination');
  assert.equal(adminVm.canRequestTransfer.value, true);
  assert.equal(adminVm.canCrossClubTransfer.value, true);
  // Unassigned player must not be selectable for transfer
  assert.deepEqual(adminVm.eligibleTransferPlayers.value.map(p => p.id), [PLAYER_A]);

  // Selecting PLAYER_A auto-selects its only active source team TEAM_A and excludes TEAM_A from same-club destinations
  ctrl.transferForm.value.playerId = PLAYER_A;
  await Vue.nextTick();
  assert.equal(ctrl.transferForm.value.fromTeamId, TEAM_A);
  assert.deepEqual(adminVm.sameClubDestinationTeams.value.map(t => t.id), [TEAM_B]);

  // Submitting transfer request calls existing sdl_v5_request_transfer RPC and stores transferRequestId receipt
  ctrl.transferForm.value.toTeamId = TEAM_B;
  ctrl.transferForm.value.reason = 'Same-club age progression';
  await Vue.nextTick();
  assert.equal(adminVm.canSubmitTransferRequest.value, true);
  assert.equal(await ctrl.submitTransferRequest(), true);
  assert.equal(ctrl.transferRequestId.value, TRANSFER_REQ_ID);
  const reqCall = rpcCalls.find(c => c.name === 'sdl_v5_request_transfer');
  assert.deepEqual(reqCall.args, {
    p_player: PLAYER_A,
    p_from: TEAM_A,
    p_to: TEAM_B,
    p_reason: 'Same-club age progression'
  });

  // SSR render of Admin panel includes both Request Transfer form and Transfer Request ID receipt with zero warnings
  const adminRender = await renderSafe(AdditionalEnrollmentPanel, {
    controller: ctrl,
    mode: 'admin',
    destinationTeams: adminTeams,
    transferPlayers: rosterRows,
    transferFromTeams: adminTeams
  });
  assert.deepEqual(adminRender.warnings, []);
  assert.match(adminRender.html, /Request Transfer/);
  assert.match(adminRender.html, /Cross-club UUID/);
  assert.match(adminRender.html, /Destination club/);
  assert.match(adminRender.html, new RegExp(TRANSFER_REQ_ID));
  adminScope.stop();

  // Family workspace: default approval actor resets to 'guardian', and transfer initiation form is NOT exposed
  const familyCtrl = useAdditionalEnrollment({ auth, enabled: true, service });
  familyCtrl.transferApprovalForm.value.asRole = 'destination';
  const familyScope = Vue.effectScope();
  const familyVm = familyScope.run(() => AdditionalEnrollmentPanel.setup(Vue.reactive({
    controller: Vue.markRaw(familyCtrl),
    mode: 'family',
    sourcePlayers: [{ id: PLAYER_A, preferred_name: 'Riley Example', team_ids: [TEAM_A], team_name: 'Team A1' }],
    sourceTeams: [{ id: TEAM_A, organization_id: CLUB_A, name: 'Team A1' }]
  })));
  assert.equal(familyCtrl.transferApprovalForm.value.asRole, 'guardian');
  assert.equal(familyVm.canRequestTransfer.value, false);
  const familyRender = await renderSafe(AdditionalEnrollmentPanel, {
    controller: familyCtrl,
    mode: 'family',
    sourcePlayers: [{ id: PLAYER_A, preferred_name: 'Riley Example', team_ids: [TEAM_A], team_name: 'Team A1' }],
    sourceTeams: [{ id: TEAM_A, organization_id: CLUB_A, name: 'Team A1' }]
  });
  assert.deepEqual(familyRender.warnings, []);
  assert.doesNotMatch(familyRender.html, /Request Transfer/);
  assert.doesNotMatch(familyRender.html, /Request Same-Club Transfer/);
  familyScope.stop();
});

test('UX-02: Team Manager exposes same-club transfer only and hides additional-club and cross-club workflows', async () => {
  const auth = createAuthStub({
    roles: ['manager'],
    organizations: [{ id: CLUB_A, name: 'Club A', roles: ['manager'] }],
    teams: [{ id: TEAM_A, organization_id: CLUB_A, name: 'Team A1', roles: ['manager'] }]
  });
  const service = createAthleteEnrollmentService({
    auth,
    athleteV1Enabled: true,
    client: { rpc: async () => ({ data: TRANSFER_REQ_ID, error: null }) }
  });
  const ctrl = useAdditionalEnrollment({ auth, enabled: true, service });

  const managerTeams = [{ id: TEAM_A, organization_id: CLUB_A, name: 'Team A1' }];
  const managerRoster = [
    { id: PLAYER_A, preferred_name: 'Riley Example', organization_id: CLUB_A, team_ids: [TEAM_A], team_name: 'Team A1' },
    { id: PLAYER_B, preferred_name: 'Other Team Player', organization_id: CLUB_A, team_ids: [TEAM_B], team_name: 'Team A2' }
  ];

  const scope = Vue.effectScope();
  const vm = scope.run(() => AdditionalEnrollmentPanel.setup(Vue.reactive({
    controller: Vue.markRaw(ctrl),
    mode: 'manager',
    sourcePlayers: [],
    sourceTeams: [],
    destinationTeams: managerTeams,
    transferPlayers: managerRoster,
    transferFromTeams: managerTeams
  })));

  // Team Manager defaults approval actor to 'destination' (same-club) and cannot switch to cross-club mode
  assert.equal(ctrl.transferApprovalForm.value.asRole, 'destination');
  assert.equal(vm.canRequestTransfer.value, true);
  assert.equal(vm.canCrossClubTransfer.value, false);
  vm.setTransferDestinationMode('cross_club');
  assert.notEqual(vm.transferDestinationMode.value, 'cross_club');
  // Only players assigned to the manager's authorized source team(s) are selectable
  assert.deepEqual(vm.eligibleTransferPlayers.value.map(p => p.id), [PLAYER_A]);

  const managerRender = await renderSafe(AdditionalEnrollmentPanel, {
    controller: ctrl,
    mode: 'manager',
    destinationTeams: managerTeams,
    transferPlayers: managerRoster,
    transferFromTeams: managerTeams
  });
  assert.deepEqual(managerRender.warnings, []);
  assert.match(managerRender.html, /Request or Approve Same-Club Transfer/);
  assert.match(managerRender.html, /Same-club destination team UUID/);
  assert.match(managerRender.html, /Destination team \(same-club\)/);
  assert.doesNotMatch(managerRender.html, /Approve Additional Club Enrollment/);
  assert.doesNotMatch(managerRender.html, /Verify request/);
  assert.doesNotMatch(managerRender.html, /Cross-club UUID/);
  assert.doesNotMatch(managerRender.html, /Destination jersey/);
  scope.stop();

  // Verify index.html mounts AdditionalEnrollmentPanel for isManagedWorkspace (admin + manager) with transfer props
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  assert.match(html, /<additional-enrollment-panel[\s\S]*?isManagedWorkspace[\s\S]*?:mode="workspaceMode"[\s\S]*?:transfer-players="managedRosterController\.rows\.value"[\s\S]*?:transfer-from-teams="managedRosterController\.teams\.value"/);
});

test('FE-03: ProfileApprovalPanel wires team selection cleanly and rejects unassigned teams', async () => {
  const auth = createAuthStub({ roles: ['club_admin'] });
  const loadedCalls = [];
  const client = {
    async rpc(name, args) {
      loadedCalls.push({ name, args });
      if (name === 'sdl_004_pilot_team_baseball_profile') {
        const snap = args.p_team === TEAM_B ? fixture.team_b_profile : fixture.team_a_profile;
        return { data: structuredClone(snap), error: null };
      }
      return { data: { ...structuredClone(fixture.team_a_profile), team_id: null, team_selection_required: true }, error: null };
    }
  };
  const ctrl = useProfileApproval({
    auth,
    enabled: true,
    service: createAthleteEnrollmentService({ auth, client, athleteV1Enabled: true })
  });

  const emitted = [];
  const propsState = Vue.reactive({
    controller: Vue.markRaw(ctrl),
    playerId: PLAYER_A,
    teams: [
      { id: TEAM_A, name: 'U10' },
      { id: TEAM_B, name: 'U12' }
    ],
    selectedTeamId: '',
    canReviewClub: true,
    canReviewTeam: true
  });

  const scope = Vue.effectScope();
  const vm = scope.run(() => ProfileApprovalPanel.setup(propsState, {
    emit: (event, payload) => {
      emitted.push({ event, payload });
      if (event === 'select-team') propsState.selectedTeamId = payload;
    }
  }));

  // Attempting to select an unassigned/unauthorized team must be ignored
  vm.chooseTeam(TEAM_ACADEMY);
  assert.equal(emitted.length, 0);
  assert.equal(vm.activeTeamId.value, '');

  // Selecting an authorized assigned team emits select-team, updates activeTeamId & activeTeamName, and loads team profile
  vm.chooseTeam(TEAM_B);
  await Vue.nextTick();
  assert.deepEqual(emitted, [{ event: 'select-team', payload: TEAM_B }]);
  assert.equal(vm.activeTeamId.value, TEAM_B);
  assert.equal(vm.activeTeamName.value, 'U12');
  assert.ok(loadedCalls.some(c => c.name === 'sdl_004_pilot_team_baseball_profile' && c.args.p_team === TEAM_B));

  // Even without parent listening to @select-team, local state updates activeTeamId cleanly
  const detachedProps = Vue.reactive({
    controller: Vue.markRaw(ctrl),
    playerId: PLAYER_A,
    teams: [{ id: TEAM_A, name: 'U10' }, { id: TEAM_B, name: 'U12' }],
    selectedTeamId: ''
  });
  const detachedVm = scope.run(() => ProfileApprovalPanel.setup(detachedProps, { emit: () => {} }));
  detachedVm.chooseTeam(TEAM_A);
  assert.equal(detachedVm.activeTeamId.value, TEAM_A);
  assert.equal(detachedVm.activeTeamName.value, 'U10');
  scope.stop();

  // Verify index.html & js/app.js wire @select-team and restrict teams to selectedPlayerApprovalTeams
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  const appJs = fs.readFileSync(path.join(repoRoot, 'js/app.js'), 'utf8');
  assert.match(html, /<profile-approval-panel[\s\S]*?:teams="selectedPlayerApprovalTeams"[\s\S]*?:selected-team-id="profileApprovalTeamId"[\s\S]*?@select-team="selectProfileApprovalTeam"/);
  assert.match(appJs, /const selectedPlayerApprovalTeams = computed/);
  assert.match(appJs, /const selectProfileApprovalTeam = teamId =>/);
});

test('FE-04: Family enrollment restricts source teams to selected child guardian memberships, excluding coach-only and sibling teams', async () => {
  // Dual-role Coach + Guardian context: TEAM_COACH_ONLY has role 'coach' only; TEAM_A & TEAM_B have 'guardian'
  const dualContext = {
    version: 1,
    user_id: fixture.account_context.user_id,
    roles: ['coach', 'guardian'],
    organizations: [
      { id: CLUB_A, name: 'Club A', roles: ['coach', 'guardian'] },
      { id: CLUB_B, name: 'Club B', roles: ['coach'] }
    ],
    teams: [
      { id: TEAM_A, organization_id: CLUB_A, name: 'Child 1 Team', roles: ['guardian'] },
      { id: TEAM_B, organization_id: CLUB_A, name: 'Child 2 Team', roles: ['guardian'] },
      { id: TEAM_COACH_ONLY, organization_id: CLUB_B, name: 'Coached Only Team', roles: ['coach'] }
    ]
  };

  // fetchGuardianRoster reuses sdl_v5_authorized_roster with p_role='guardian' and returns per-child team_ids
  const rpcCalls = [];
  const guardianPage = await fetchGuardianRoster(dualContext, {}, {
    client: {
      async rpc(name, args) {
        rpcCalls.push({ name, args });
        return {
          data: {
            version: 1,
            role: 'guardian',
            next_after: null,
            rows: [
              { id: PLAYER_A, organization_id: CLUB_A, team_ids: [TEAM_A], preferred_name: 'Child One', jersey: '07', position: 'P', throws: 'R', bats: 'R' },
              { id: PLAYER_B, organization_id: CLUB_A, team_ids: [TEAM_B], preferred_name: 'Child Two', jersey: '12', position: 'C', throws: 'R', bats: 'R' },
              { id: PLAYER_UNASSIGNED, organization_id: CLUB_A, team_ids: [], preferred_name: 'Child Unassigned', jersey: '', position: '', throws: '', bats: '' }
            ]
          },
          error: null
        };
      }
    }
  });
  assert.equal(rpcCalls[0].name, 'sdl_v5_authorized_roster');
  assert.equal(rpcCalls[0].args.p_role, 'guardian');
  assert.deepEqual(guardianPage.rows[0].team_ids, [TEAM_A]);

  // Guardian-only team filter removes TEAM_COACH_ONLY before passing to AdditionalEnrollmentPanel
  const guardianTeamsOnly = dualContext.teams.filter(t => t.roles.includes('guardian'));
  assert.equal(guardianTeamsOnly.some(t => t.id === TEAM_COACH_ONLY), false);

  const auth = createAuthStub({ roles: ['coach', 'guardian'], organizations: dualContext.organizations, teams: dualContext.teams });
  const ctrl = useAdditionalEnrollment({
    auth,
    enabled: true,
    service: createAthleteEnrollmentService({ auth, athleteV1Enabled: true, client: { rpc: async () => ({ data: null, error: null }) } })
  });

  const scope = Vue.effectScope();
  const vm = scope.run(() => AdditionalEnrollmentPanel.setup(Vue.reactive({
    controller: Vue.markRaw(ctrl),
    mode: 'family',
    sourcePlayers: guardianPage.rows,
    sourceTeams: guardianTeamsOnly
  })));

  // No child selected -> no source teams selectable
  assert.deepEqual(vm.eligibleSourceTeams.value, []);

  // Select Child One -> ONLY TEAM_A is eligible (not Child Two's TEAM_B and never TEAM_COACH_ONLY), auto-selected
  ctrl.requestForm.value.sourcePlayerId = PLAYER_A;
  await Vue.nextTick();
  assert.deepEqual(vm.eligibleSourceTeams.value.map(t => t.id), [TEAM_A]);
  assert.equal(ctrl.requestForm.value.sourceTeamId, TEAM_A);

  // Switch to Child Two -> sourceTeamId resets cleanly to TEAM_B
  ctrl.requestForm.value.sourcePlayerId = PLAYER_B;
  await Vue.nextTick();
  assert.deepEqual(vm.eligibleSourceTeams.value.map(t => t.id), [TEAM_B]);
  assert.equal(ctrl.requestForm.value.sourceTeamId, TEAM_B);

  // Switch to Unassigned Child (team_ids: []) -> zero eligible teams, sourceTeamId cleared (never inherits sibling team!)
  ctrl.requestForm.value.sourcePlayerId = PLAYER_UNASSIGNED;
  await Vue.nextTick();
  assert.deepEqual(vm.eligibleSourceTeams.value, []);
  assert.equal(ctrl.requestForm.value.sourceTeamId, '');
  scope.stop();

  // Verify index.html binds :source-teams="familyGuardianTeams" instead of ordinaryTeams
  const html = fs.readFileSync(path.join(repoRoot, 'index.html'), 'utf8');
  assert.match(html, /<additional-enrollment-panel[\s\S]*?mode="family"[\s\S]*?:source-teams="familyGuardianTeams"/);
  assert.doesNotMatch(html, /<additional-enrollment-panel[\s\S]*?mode="family"[\s\S]*?:source-teams="ordinaryTeams"/);
});

test('FE-05: Multi-club ParentHome keeps one permanent athlete card and selects each authorized club profile for Profile and Videos', async () => {
  const twoClubPlayers = [
    { id: PLAYER_A, athlete_id: ATHLETE_ID, preferred_name: 'Riley Example', organization_id: CLUB_A, club_name: 'Club Alpha', team_id: TEAM_A, team_ids: [TEAM_A], team_name: 'U10', jersey: '07', position: 'P', bats: 'R', throws: 'R' },
    { id: PLAYER_B, athlete_id: ATHLETE_ID, preferred_name: 'Riley Example', organization_id: CLUB_B, club_name: 'Academy Beta', team_id: TEAM_ACADEMY, team_ids: [TEAM_ACADEMY], team_name: 'Academy', jersey: '19', position: 'OF', bats: 'R', throws: 'R' }
  ];

  // Setup behavior: 1 permanent athlete card, switcher chooses PLAYER_B cleanly and ignores unauthorized IDs
  const scope = Vue.effectScope();
  const vm = scope.run(() => ParentHome.setup(Vue.reactive({
    players: twoClubPlayers,
    accountEmail: 'guardian@example.com',
    athleteV1Enabled: true
  }), { emit: () => {} }));

  assert.equal(vm.athleteCards.value.length, 1);
  assert.equal(vm.athleteCards.value[0].athlete_id, ATHLETE_ID);
  assert.equal(vm.athleteCards.value[0].clubProfiles.length, 2);
  assert.equal(vm.activeClubProfile(vm.athleteCards.value[0]).id, PLAYER_A);

  // Switch active club profile to Club B -> activeClubProfile returns PLAYER_B
  vm.selectClubProfile(vm.athleteCards.value[0], PLAYER_B);
  assert.equal(vm.activeClubProfile(vm.athleteCards.value[0]).id, PLAYER_B);
  assert.equal(vm.activeClubProfile(vm.athleteCards.value[0]).club_name, 'Academy Beta');

  // Unauthorized player ID cannot be selected
  vm.selectClubProfile(vm.athleteCards.value[0], PLAYER_UNASSIGNED);
  assert.equal(vm.activeClubProfile(vm.athleteCards.value[0]).id, PLAYER_B);
  scope.stop();

  // SSR render verifies 1 permanent athlete card (no All Kids (2)), 2 clubs badge, and both club profile pills rendered
  const render = await renderSafe(ParentHome, {
    players: twoClubPlayers,
    accountEmail: 'guardian@example.com',
    athleteV1Enabled: true
  });
  assert.deepEqual(render.warnings, []);
  assert.equal(render.html.includes('2 clubs'), true);
  assert.equal(render.html.includes('All Kids (2)'), false);
  assert.match(render.html, /Select club profile for Riley Example/);
  assert.match(render.html, /Club Alpha · U10 \(#07\)/);
  assert.match(render.html, /Academy Beta · Academy \(#19\)/);
});
