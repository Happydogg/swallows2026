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

const { ATHLETE_V1_ENABLED, SUBMISSION_FEATURES_ENABLED } = await import('../../js/config.js');
const { fetchManagedRoster } = await import('../../js/accountContextService.js');
const { createManagedRosterAdminService } = await import('../../js/managedRosterAdminService.js');
const { createPerformanceService } = await import('../../js/performanceService.js');
const { createAthleteHistoryService } = await import('../../js/athleteHistoryService.js');
const { createAthleteEnrollmentService } = await import('../../js/athleteEnrollmentService.js');
const { groupMyPlayers, deduplicateHistoryMeasurements } = await import('../../utils/dashboardUtils.js');
const { useAthleteHistory } = await import('../../composables/useAthleteHistory.js');
const { useAdditionalEnrollment } = await import('../../composables/useAdditionalEnrollment.js');
const { useProfileApproval } = await import('../../composables/useProfileApproval.js');
const { useManagedRoster } = await import('../../composables/useManagedRoster.js');
const { usePerformanceWorkspace } = await import('../../composables/usePerformanceWorkspace.js');
const { ParentHome } = await import('../../components/ParentHome.js');
const { AthleteHistoryPanel } = await import('../../components/AthleteHistoryPanel.js');
const { AdditionalEnrollmentPanel } = await import('../../components/AdditionalEnrollmentPanel.js');
const { ProfileApprovalPanel } = await import('../../components/ProfileApprovalPanel.js');
const { ManagedRoster } = await import('../../components/ManagedRoster.js');
const { PerformanceWorkspace } = await import('../../components/PerformanceWorkspace.js');

const ATHLETE_ID = '00000000-0000-4000-8000-000000000101';
const CLUB_A = '00000000-0000-4000-8000-000000000102';
const CLUB_B = '00000000-0000-4000-8000-000000000103';
const PLAYER_A = '00000000-0000-4000-8000-000000000104';
const PLAYER_B = '00000000-0000-4000-8000-000000000105';
const TEAM_A = '00000000-0000-4000-8000-000000000106';
const TEAM_B = '00000000-0000-4000-8000-000000000107';
const TEAM_ACADEMY = '00000000-0000-4000-8000-000000000108';

function createAuthStub({ userId = fixture.account_context.user_id, roles = ['guardian'], organizations = [], teams = [] } = {}) {
  let version = 1;
  const authUser = Vue.ref({ id: userId, email: 'guardian@example.com' });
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
    isCurrentIdentity: id => Boolean(id?.userId) && id.version === version && id.userId === authUser.value?.id,
    switchAccount(nextId) {
      version++;
      authUser.value = nextId ? { id: nextId, email: `${nextId}@example.com` } : null;
    }
  };
}

test('Scenario 1: One athlete enrolled in two clubs appears once in Family selection (permanent athlete_id)', async () => {
  const twoClubPlayers = [
    { id: PLAYER_A, athlete_id: ATHLETE_ID, preferred_name: 'Riley Example', club_name: 'Example Club', team_id: TEAM_A, team_name: 'U10', jersey: '07', position: 'P', bats: 'R', throws: 'R' },
    { id: PLAYER_B, athlete_id: ATHLETE_ID, preferred_name: 'Riley Example', club_name: 'Example Academy', team_id: TEAM_ACADEMY, team_name: 'Academy', jersey: '07', position: null, bats: 'R', throws: 'R' }
  ];
  const links = [{ athlete_id: ATHLETE_ID, status: 'verified', relationship: 'parent' }];
  const grouped = groupMyPlayers(twoClubPlayers, links, [], fixture.guardian_athletes.items);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].athlete_id, ATHLETE_ID);
  assert.equal(grouped[0].profiles.length, 2);
  assert.equal(grouped[0].memberships.length, 2);

  const html = await renderToString(Vue.createSSRApp(ParentHome, {
    players: twoClubPlayers,
    accountEmail: 'guardian@example.com',
    athleteV1Enabled: true
  }));
  const cardMatches = html.match(/Riley Example/g) || [];
  assert.equal(html.includes('2 clubs'), true);
  assert.equal(html.includes('All Kids (2)'), false); // Deduplicated to 1 athlete!
  assert.ok(cardMatches.length >= 1);
});

test('Scenario 2: Same athlete has concurrent team jerseys/positions with leading zeros preserved and normalized conflict handling', async () => {
  const auth = createAuthStub({
    roles: ['club_admin'],
    organizations: [{ id: CLUB_A, name: 'Example Club', roles: ['club_admin'] }],
    teams: [
      { id: TEAM_A, organization_id: CLUB_A, name: 'U10', roles: ['club_admin'] },
      { id: TEAM_B, organization_id: CLUB_A, name: 'U12', roles: ['club_admin'] }
    ]
  });

  const rpcCalls = [];
  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'sdl_v5_authorized_roster') {
        return { data: structuredClone(fixture.managed_roster), error: null };
      }
      if (name === 'sdl_v5_set_team_profile' && args.p_jersey === '7') {
        return { data: null, error: fixture.errors.normalized_jersey, status: 409 };
      }
      if (name === 'sdl_v5_register_player' && args.p_jersey === '07') {
        return { data: null, error: { code: '23505', message: 'duplicate jersey' }, status: 409 };
      }
      return { data: null, error: null };
    }
  };

  // Roster read preserves scope_actions and team-specific jersey/position
  const page = await fetchManagedRoster(auth.accountContext.value, { role: 'club_admin', organizationId: CLUB_A, teamId: TEAM_B }, { client });
  assert.equal(page.rows[0].jersey, '19');
  assert.equal(page.rows[0].position, 'OF');
  assert.equal(page.rows[0].scope_actions.enter_official_statistics, true);
  assert.equal(page.rows[0].scope_actions.review_parent_statistics, false);

  const adminService = createManagedRosterAdminService({ auth, client });
  // Preserves leading zero "07" and expected prior values
  await adminService.setTeamProfile({
    role: 'club_admin', organizationId: CLUB_A, teamId: TEAM_A, playerId: PLAYER_A,
    jersey: '07', position: 'P', expectedJersey: '12', expectedPosition: 'SS', reason: 'Assign #07 on U10'
  });
  const profileCall = rpcCalls.find(c => c.name === 'sdl_v5_set_team_profile');
  assert.equal(profileCall.args.p_jersey, '07');
  assert.equal(profileCall.args.p_expected_jersey, '12');
  assert.equal(profileCall.args.p_expected_position, 'SS');

  // Normalized conflict ("7" conflicts with "07" on same team)
  await assert.rejects(adminService.setTeamProfile({
    role: 'club_admin', organizationId: CLUB_A, teamId: TEAM_A, playerId: PLAYER_A,
    jersey: '7', position: 'P', expectedJersey: '07', expectedPosition: 'P', reason: 'Conflict test'
  }), { status: 409 });

  // Registration 23505 jersey conflict returns 409 with exact message
  await assert.rejects(adminService.registerPlayer({
    role: 'club_admin', organizationId: CLUB_A, teamId: TEAM_A, name: 'New Player', jersey: '07',
    reason: 'Conflict', requestKey: crypto.randomUUID()
  }), { status: 409, message: 'Choose a different jersey for the selected team, then retry.' });
});

test('Scenario 3, 4 & 5: Additional club enrollment preserves source membership, transfers stay separate, and conflicts/revocations work', async () => {
  const auth = createAuthStub({ roles: ['guardian', 'club_admin'] });
  const rpcCalls = [];
  const usedRequests = new Set();
  const revokedRequests = new Set();

  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'sdl_v5_request_additional_club') {
        if (args.p_destination_team === TEAM_A) return { data: null, error: { code: 'PT409', message: 'duplicate' }, status: 409 };
        return { data: fixture.additional_enrollment.request, error: null };
      }
      if (name === 'sdl_v5_revoke_additional_club') {
        revokedRequests.add(args.p_request);
        return { data: null, error: null };
      }
      if (name === 'sdl_v5_review_additional_club') {
        if (revokedRequests.has(args.p_request) || usedRequests.has(args.p_request)) {
          return { data: null, error: { code: 'PT409', message: 'closed or revoked' }, status: 409 };
        }
        return { data: structuredClone(fixture.additional_enrollment.preview), error: null };
      }
      if (name === 'sdl_v5_approve_additional_club') {
        if (args.p_jersey === '99') return { data: null, error: { code: '23505', message: 'jersey conflict' }, status: 409 };
        usedRequests.add(args.p_request);
        return { data: fixture.additional_enrollment.approval, error: null };
      }
      if (name === 'sdl_v5_request_transfer') {
        return { data: fixture.transfer.request, error: null };
      }
      if (name === 'sdl_v5_approve_transfer') {
        return { data: args.p_as === 'destination' ? fixture.transfer.destination_completion : fixture.transfer.guardian_approval, error: null };
      }
      return { data: null, error: { code: 'PGRST202' }, status: 404 };
    }
  };

  const service = createAthleteEnrollmentService({ auth, client });
  const ctrl = useAdditionalEnrollment({ auth, enabled: true, service });

  // Scenario 3: Guardian creates additional-club request (does not terminate source)
  ctrl.requestForm.value = { sourcePlayerId: PLAYER_A, sourceTeamId: TEAM_A, destinationTeamId: TEAM_ACADEMY, preferredName: 'Riley Example' };
  assert.equal(await ctrl.createAdditionalClubRequest(), true);
  assert.equal(ctrl.issuedRequestId.value, fixture.additional_enrollment.request);

  // Destination Club Admin reviews (zero source-club private data) & approves
  assert.equal(await ctrl.reviewAdditionalClubRequest(fixture.additional_enrollment.request), true);
  assert.equal(ctrl.reviewPreview.value.team_id, TEAM_ACADEMY);
  assert.equal(ctrl.reviewPreview.value.preferred_name, 'Riley Example');
  // Jersey conflict handled cleanly
  ctrl.approvalForm.value = { jersey: '99', reason: 'Conflict test' };
  assert.equal(await ctrl.approveAdditionalClubRequest(), false);
  assert.match(ctrl.adminError.value, /Jersey number conflicts/i);
  // Valid jersey "07" succeeds and returns destination player UUID
  ctrl.approvalForm.value = { jersey: '07', reason: 'Approved additional academy enrollment' };
  assert.equal(await ctrl.approveAdditionalClubRequest(), true);
  assert.equal(ctrl.approvedPlayerId.value, PLAYER_B);

  // Scenario 5: Consumed request is rejected on second review, duplicate request 409 handled, revocation works
  assert.equal(await ctrl.reviewAdditionalClubRequest(fixture.additional_enrollment.request), false);
  assert.match(ctrl.adminError.value, /expired, revoked, already used/i);
  ctrl.requestForm.value = { sourcePlayerId: PLAYER_A, sourceTeamId: TEAM_A, destinationTeamId: TEAM_A, preferredName: 'Riley Example' };
  assert.equal(await ctrl.createAdditionalClubRequest(), false);
  assert.match(ctrl.guardianError.value, /already exists/i);
  assert.equal(await ctrl.revokeAdditionalClubRequest(fixture.additional_enrollment.request), true);

  // Scenario 4: Separate Transfer workflow (guardian partial approval -> false, destination completion -> true)
  ctrl.transferForm.value = { playerId: PLAYER_A, fromTeamId: TEAM_A, toTeamId: TEAM_B, reason: 'Move to U12' };
  assert.equal(await ctrl.submitTransferRequest(), true);
  assert.equal(ctrl.transferRequestId.value, fixture.transfer.request);
  ctrl.transferApprovalForm.value = { requestId: fixture.transfer.request, asRole: 'guardian', jersey: '19', reason: 'Guardian approves' };
  assert.equal(await ctrl.submitTransferApproval(), true);
  assert.equal(ctrl.transferCompleted.value, false);
  ctrl.transferApprovalForm.value = { requestId: fixture.transfer.request, asRole: 'destination', jersey: '19', reason: 'Destination completes' };
  assert.equal(await ctrl.submitTransferApproval(), true);
  assert.equal(ctrl.transferCompleted.value, true);
});

test('Scenario 6 & 7: Coach team-scoped performance prevents cross-team writes and Coach+Guardian maintains separate operating contexts', async () => {
  const auth = createAuthStub({ roles: ['guardian', 'coach'] });
  const rpcCalls = [];
  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'sdl_004_pilot_workspace') {
        return { data: { protocols: [{ id: 'exit-radar-v1', label: 'Exit Velocity', metric: 'exit_velo', unit: 'mph' }] }, error: null };
      }
      if (name === 'sdl_004_pilot_performance') {
        if (args.p_team === TEAM_B) return { data: null, error: { code: '42501', message: 'Forbidden' }, status: 403 };
        return { data: [], error: null };
      }
      if (name === 'sdl_004_pilot_submit_team_performance') {
        if (args.p_team === TEAM_B) return { data: null, error: { code: '42501', message: 'Coach not assigned to Team B' }, status: 403 };
        return { data: { id: fixture.official_write.id, status: args.p_official ? 'approved' : 'pending', revision: 1 }, error: null };
      }
      return { data: null, error: null };
    }
  };

  const perfService = createPerformanceService({ auth, client });

  // Coach workspace: explicit p_team sent; cross-team TEAM_B rejected with 403
  const mode = Vue.ref('coach');
  const activeTeam = Vue.ref(TEAM_A);
  const scope = Vue.effectScope();
  const perf = scope.run(() => usePerformanceWorkspace({
    auth,
    playerId: () => PLAYER_A,
    mode: () => mode.value,
    teamId: () => activeTeam.value,
    context: () => auth.authUser.value.id,
    onUpdated: () => {},
    service: perfService
  }));
  const waitReady = async () => { for (let i = 0; i < 10 && perf.busy.value; i++) await new Promise(r => setTimeout(r, 0)); };
  await waitReady();
  assert.equal(perf.ready.value, true);
  assert.equal(perf.official.value, true);
  perf.form.value = { protocolId: 'exit-radar-v1', value: '73', date: '2026-11-19', evidence: 'Radar check', reason: '' };
  await perf.save();
  const coachSubmit = rpcCalls.find(c => c.name === 'sdl_004_pilot_submit_team_performance');
  assert.equal(coachSubmit.args.p_team, TEAM_A);
  assert.equal(coachSubmit.args.p_official, true);

  // Unauthorized Team B write clears ready/rows and fails closed
  activeTeam.value = TEAM_B;
  await waitReady();
  perf.form.value = { protocolId: 'exit-radar-v1', value: '75', date: '2026-11-19', evidence: 'Cross team', reason: '' };
  await perf.save();
  assert.match(perf.error.value, /cannot perform this action/i);
  assert.equal(perf.ready.value, false);

  // Switch same dual-role user to Family workspace -> official MUST be false!
  mode.value = 'family';
  activeTeam.value = TEAM_A;
  await waitReady();
  assert.equal(perf.official.value, false);
  perf.form.value = { protocolId: 'exit-radar-v1', value: '71', date: '2026-11-19', evidence: 'Backyard radar', reason: '' };
  await perf.save();
  const familySubmit = rpcCalls.filter(c => c.name === 'sdl_004_pilot_submit_team_performance').at(-1);
  assert.equal(familySubmit.args.p_team, TEAM_A);
  assert.equal(familySubmit.args.p_official, false);
  scope.stop();
});

test('Scenario 8: Club and team profile approvals behave independently (Team A edit does not invalidate Team B)', async () => {
  const auth = createAuthStub({ roles: ['coach'] });
  const state = {
    [TEAM_A]: structuredClone(fixture.team_a_profile),
    [TEAM_B]: structuredClone(fixture.team_b_profile)
  };
  const rpcCalls = [];
  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (name === 'sdl_004_pilot_team_baseball_profile') {
        return { data: structuredClone(state[args.p_team]), error: null };
      }
      if (name === 'sdl_v5_review_team_profile') {
        state[args.p_team].team_approved = args.p_approved;
        state[args.p_team].approved = state[args.p_team].club_approved && args.p_approved;
        return { data: null, error: null };
      }
      if (name === 'sdl_v5_review_club_profile') {
        for (const t of [TEAM_A, TEAM_B]) {
          state[t].club_approved = args.p_approved;
          state[t].approved = args.p_approved && state[t].team_approved;
        }
        return { data: null, error: null };
      }
      return { data: null, error: null };
    }
  };

  const service = createAthleteEnrollmentService({ auth, client });
  const approval = useProfileApproval({ auth, enabled: true, service });

  // Team A starts approved; Team B starts club_approved=true, team_approved=false
  await approval.loadProfile(PLAYER_A, TEAM_B);
  assert.equal(approval.profile.value.club_approved, true);
  assert.equal(approval.profile.value.team_approved, false);
  assert.equal(approval.profile.value.team_profile.jersey, '19');

  // Approve Team B using exact team_profile snapshot
  approval.teamConfirmed.value = true;
  assert.equal(await approval.reviewTeam(true), true);
  assert.equal(state[TEAM_B].team_approved, true);
  assert.equal(state[TEAM_A].team_approved, true);

  // Revoke Team A approval -> Team B MUST remain approved!
  await approval.loadProfile(PLAYER_A, TEAM_A);
  assert.equal(await approval.reviewTeam(false), true);
  assert.equal(state[TEAM_A].team_approved, false);
  assert.equal(state[TEAM_B].team_approved, true); // Independent!
  assert.equal(state[TEAM_A].club_approved, true); // Club approval unaffected!

  // Revoke club approval -> uses sdl_v5_review_club_profile with null expected
  assert.equal(await approval.reviewClub(false), true);
  const clubRevoke = rpcCalls.find(c => c.name === 'sdl_v5_review_club_profile');
  assert.equal(clubRevoke.args.p_approved, false);
  assert.equal(clubRevoke.args.p_expected, null);
  assert.equal(state[TEAM_B].team_approved, true); // Team B approval remains independent!
});

test('Scenario 9, 10, 11, 12 & 13: Consolidated history provenance, deduplication, pagination/filters, 403/401 clearing, media playback gating, and legacy records', async () => {
  const auth = createAuthStub({ roles: ['guardian'] });
  const rpcCalls = [];
  let denyNext = false;

  const pageOne = structuredClone(fixture.history_page_one);
  // Add an unavailable historical video + invalidated official record to test Scenarios 9 & 12
  const historicalVideo = {
    kind: 'video',
    id: '00000000-0000-4000-8000-000000000199',
    date: null,
    occurred_at: '2025-05-01T12:00:00+00:00',
    player_id: null,
    organization_id: CLUB_A,
    club_name: 'Example Club',
    team_id: null,
    team_name: null,
    season_id: null,
    data: { category: 'pitching', status: 'approved', source_kind: 'legacy', enrollment_id: null, date_source: 'submitted_at', recording_date: null, private_playback: false, shared_team_id: null }
  };
  const invalidatedOfficial = {
    kind: 'official',
    id: '00000000-0000-4000-8000-000000000198',
    date: '2026-09-01',
    occurred_at: null,
    player_id: PLAYER_A,
    organization_id: CLUB_A,
    club_name: 'Example Club',
    team_id: null,
    team_name: null,
    season_id: null,
    data: { metric: 'throwing_velo', value: null, protocol_id: 'throw-radar-v1', unit: 'mph', session_id: null, submission_id: null, enrollment_id: null, approved_at: null, invalidated_at: '2026-09-02T00:00:00+00:00', status: 'invalidated' }
  };
  pageOne.items.push(historicalVideo, invalidatedOfficial);

  const client = {
    async rpc(name, args) {
      rpcCalls.push({ name, args });
      if (denyNext) return { data: null, error: fixture.errors.scope, status: 403 };
      if (name === 'sdl_v5_guardian_athletes') {
        return { data: structuredClone(fixture.guardian_athletes), error: null };
      }
      if (name === 'sdl_v5_guardian_athlete_history') {
        if (args.p_cursor) return { data: structuredClone(fixture.history_page_two), error: null };
        return { data: structuredClone(pageOne), error: null };
      }
      return { data: null, error: { code: 'PGRST202' }, status: 404 };
    }
  };

  const mediaCalls = [];
  const mediaService = {
    async submissionPlayback(id) { mediaCalls.push(['private', id]); return new Blob(['mp4'], { type: 'video/mp4' }); },
    async sharedPlayback(id, team) { mediaCalls.push(['shared', id, team]); return new Blob(['mp4'], { type: 'video/mp4' }); },
    async sharedDownload(id, team) { mediaCalls.push(['download', id, team]); return new Blob(['mp4'], { type: 'video/mp4' }); }
  };

  const history = useAthleteHistory({
    auth,
    workspaceMode: Vue.ref('family'),
    enabled: true,
    service: createAthleteHistoryService({ auth, client }),
    mediaService,
    urls: { createObjectURL: () => 'blob:synthetic', revokeObjectURL: () => {} }
  });

  // Load athletes & page 1
  assert.equal(await history.loadAthletes(), true);
  assert.equal(history.selectedAthleteId.value, ATHLETE_ID);
  assert.equal(await history.loadHistory(), true);

  // Scenario 9: Linked approved parent submission (112) + official item (110) counted ONCE in progression
  const deduped = deduplicateHistoryMeasurements(history.items.value);
  assert.equal(deduped.filter(i => i.data?.metric === 'exit_velo').length, 1);
  assert.equal(deduped.some(i => i.kind === 'official' && i.id === '00000000-0000-4000-8000-000000000110'), true);

  // Scenario 10: Opaque next_cursor passed unchanged to page 2; duplicate prevention; filter resets cursor
  assert.ok(history.nextCursor.value);
  assert.equal(await history.loadMore(), true);
  const page2Call = rpcCalls.at(-1);
  assert.deepEqual(page2Call.args.p_cursor, pageOne.next_cursor);
  assert.equal(history.nextCursor.value, null);
  assert.equal(history.items.value.length, pageOne.items.length + fixture.history_page_two.items.length);

  // Filter change clears cursor and passes club/team/date/types cleanly
  await history.updateFilters({ clubId: CLUB_A, from: '2026-08-01', to: '2026-12-01', types: ['official', 'video'] });
  const filterCall = rpcCalls.at(-1);
  assert.equal(filterCall.args.p_cursor, null);
  assert.equal(filterCall.args.p_club, CLUB_A);
  assert.equal(filterCall.args.p_from, '2026-08-01');
  assert.deepEqual(filterCall.args.p_types, ['official', 'video']);

  // Scenario 12: Authorized video plays; unavailable historical video does NOT call mediaService!
  const playableVideo = history.items.value.find(i => i.id === '00000000-0000-4000-8000-000000000109');
  const blockedVideo = history.items.value.find(i => i.id === '00000000-0000-4000-8000-000000000199');
  assert.equal(history.canPlayPrivate(playableVideo), true);
  assert.equal(await history.playHistoryMedia(playableVideo, 'private'), true);
  assert.equal(mediaCalls.at(-1)[0], 'private');
  assert.equal(history.canPlayPrivate(blockedVideo), false);
  assert.equal(history.sharedTeamFor(blockedVideo), null);
  const callsBeforeBlocked = mediaCalls.length;
  assert.equal(await history.playHistoryMedia(blockedVideo), false);
  assert.equal(mediaCalls.length, callsBeforeBlocked);
  assert.match(history.playbackError.value, /unavailable/i);

  // Scenario 11: 403 authorization failure clears all cached history & athletes immediately
  denyNext = true;
  assert.equal(await history.loadHistory(), false);
  assert.equal(history.denied.value, true);
  assert.equal(history.items.value.length, 0);
  assert.equal(history.athletes.value.length, 0);

  // Scenario 13: Hosted gates & legacy CSV remain safely disabled
  assert.equal(ATHLETE_V1_ENABLED, false);
  assert.equal(SUBMISSION_FEATURES_ENABLED, false);
});

test('Scenario 14: Vue 3 SSR renders all new V1 components cleanly with zero warnings', async () => {
  const auth = createAuthStub({ roles: ['guardian', 'coach', 'club_admin'] });
  const history = useAthleteHistory({
    auth,
    workspaceMode: Vue.ref('family'),
    enabled: true,
    service: createAthleteHistoryService({
      auth,
      client: {
        async rpc(name) {
          if (name === 'sdl_v5_guardian_athletes') return { data: structuredClone(fixture.guardian_athletes), error: null };
          return { data: structuredClone(fixture.history_page_one), error: null };
        }
      }
    })
  });
  await history.loadAthletes();
  await history.loadHistory();

  const enrollment = useAdditionalEnrollment({ auth, enabled: true, service: createAthleteEnrollmentService({ auth, client: { rpc: async () => ({ data: null, error: null }) } }) });
  const approval = useProfileApproval({
    auth,
    enabled: true,
    service: createAthleteEnrollmentService({ auth, client: { rpc: async () => ({ data: structuredClone(fixture.team_a_profile), error: null }) } })
  });
  await approval.loadProfile(PLAYER_A, TEAM_A);

  const warnings = [];
  const renderSafe = (comp, props) => {
    const app = Vue.createSSRApp(comp, props);
    app.config.warnHandler = msg => warnings.push(msg);
    return renderToString(app);
  };

  const histHtml = await renderSafe(AthleteHistoryPanel, { controller: history });
  assert.match(histHtml, /Consolidated Family History/);
  assert.match(histHtml, /#07/);
  assert.match(histHtml, /Linked to official result/);
  assert.doesNotMatch(histHtml, /Filter by season/i);

  const enrollHtml = await renderSafe(AdditionalEnrollmentPanel, {
    controller: enrollment,
    mode: 'family',
    sourcePlayers: [{ id: PLAYER_A, preferred_name: 'Riley Example', team_id: TEAM_A, team_name: 'U10' }],
    sourceTeams: [{ id: TEAM_A, name: 'U10' }]
  });
  assert.match(enrollHtml, /Join an Additional Club/);
  assert.match(enrollHtml, /Separate Workflow: Club or Team Transfer/);

  const approvalHtml = await renderSafe(ProfileApprovalPanel, {
    controller: approval,
    playerId: PLAYER_A,
    teams: [{ id: TEAM_A, name: 'U10' }, { id: TEAM_B, name: 'U12' }],
    selectedTeamId: TEAM_A,
    canReviewClub: true,
    canReviewTeam: true
  });
  assert.match(approvalHtml, /Club Profile/);
  assert.match(approvalHtml, /Team Profile · U10/);
  assert.match(approvalHtml, /#07/);

  assert.deepEqual(warnings, []);
});
