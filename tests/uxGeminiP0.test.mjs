import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

const read = p => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

test('LoginLanding localizes OTP, invite, and hero labels across EN, ZH, and JA', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);
  if (!globalThis.window) {
    globalThis.window = {
      location: { origin: 'https://sdl-ux-live.pages.dev' },
      supabase: { createClient: () => ({}) }
    };
  }
  const { LoginLanding } = await import('../components/LoginLanding.js');
  const controller = { setAuthMethod() {}, authMethod: globalThis.Vue?.ref('email') };

  for (const [lang, expectedSend, expectedInvite] of [
    ['en', 'Send email code', 'Continue with verified email'],
    ['zh', '發送電郵驗證碼', '使用已驗證電郵繼續'],
    ['ja', '確認コードを送信', '認証済みメールで続行']
  ]) {
    const setup = LoginLanding.setup({ controller, currentLang: lang });
    assert.equal(setup.label('sendCode'), expectedSend);
    assert.equal(setup.label('continueVerified'), expectedInvite);
    assert.ok(setup.label('badge').length > 0);
    assert.ok(setup.label('phoneUnavailable').length > 0);
  }
  assert.doesNotMatch(LoginLanding.template, /Send email code|Continue with verified email|Private invitation token/);
});

test('AccountFamilyPanel omits missing team placeholder and formats available team or position cleanly', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);
  const { AccountFamilyPanel } = await import('../components/AuthFamilyPanels.js');

  const setup = AccountFamilyPanel.setup({
    user: { email: 'parent@example.invalid', email_confirmed_at: '2026-12-18T00:00:00Z' },
    players: [],
    links: [
      { athlete_id: 'a1', status: 'verified', relationship: 'parent' },
      { athlete_id: 'a2', status: 'verified', relationship: 'guardian' }
    ]
  });

  const withoutTeam = setup.childSummary({ id: 'p1', athlete_id: 'a1', jersey: '61', position: 'P/OF' });
  assert.equal(withoutTeam, '#61 · P/OF · parent');
  assert.doesNotMatch(withoutTeam, /Team not available/i);

  const withoutTeamOrPosition = setup.childSummary({ id: 'p1', athlete_id: 'a1', jersey: '61' });
  assert.equal(withoutTeamOrPosition, '#61 · parent');

  const withTeam = setup.childSummary({ id: 'p2', athlete_id: 'a2', jersey: '12', team_name: 'Swallows U12' });
  assert.equal(withTeam, '#12 · Swallows U12 · guardian');

  assert.doesNotMatch(AccountFamilyPanel.template, /Team not available/);
});

test('Me tab renders verified club and team names and MediaConsentPanel shows clear unavailable guidance', () => {
  const html = read('index.html');
  assert.match(html, /aria-label="Authorized clubs and teams"/);
  assert.match(html, /v-for="team in ordinaryTeams"/);
  const meHeading = html.indexOf('aria-label="Account and settings"');
  const meLegal = html.indexOf('location="me"');
  assert.ok(meHeading > 0 && meLegal > meHeading, 'AccountLegalPanel on Me must appear inside/below Me section heading');

  const consent = read('components/MediaConsentPanel.js');
  assert.match(consent, /Re-acceptance is currently unavailable for this profile\./);
  assert.match(consent, /Withdraw sharing consent/);
  assert.match(consent, /Grant sharing consent/);
});

test('Declutter pass removes staging jargon from Parent Team and simplifies ActionCenter and VideoLibrary', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);

  const browser = read('components/StagingDataBrowser.js');
  assert.doesNotMatch(browser, /Connected to SDL staging/);
  assert.match(browser, /open-profile/);

  const videoLib = read('components/VideoLibrary.js');
  assert.doesNotMatch(videoLib, /Private staging media|Parent submissions and Team Clubhouse/);

  const { ActionCenter } = await import('../components/ActionCenter.js');
  const emptySetup = ActionCenter.setup({ items: [], status: 'ready' }, { emit() {} });
  assert.equal(emptySetup.visible.value, false);

  const singleOptional = ActionCenter.setup({
    items: [{ kind: 'media_consent', available: true, description: 'Optional video sharing' }],
    status: 'ready'
  }, { emit() {} });
  assert.equal(singleOptional.visible.value, true);
  assert.equal(singleOptional.compactOptional.value, true);
});

test('TeamCrest renders Swallows YS emblem for Swallows names and initials for other teams', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);
  const { TeamCrest } = await import('../components/TeamCrest.js');

  const swallows = TeamCrest.setup({ name: 'Swallows U12', size: 'lg' });
  assert.equal(swallows.isSwallows.value, true);
  assert.equal(swallows.initials.value, 'SU');

  const other = TeamCrest.setup({ name: 'Harbour Titans', size: 'sm' });
  assert.equal(other.isSwallows.value, false);
  assert.equal(other.initials.value, 'HT');
});

test('CoachHome adapts cleanly to single-team and multi-club/multi-team scopes', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);
  const { CoachHome } = await import('../components/CoachHome.js');

  const multi = CoachHome.setup({
    roster: [
      { id: 'p1', team_id: 't1', team_name: 'Swallows U12', preferred_name: 'Ethan Chen', jersey: '12' },
      { id: 'p2', team_id: 't2', team_name: 'Swallows U10', preferred_name: 'Noah Lam', jersey: '10' }
    ],
    organizations: [{ id: 'o1', name: 'Swallows Baseball Club' }],
    teams: [{ id: 't1', organization_id: 'o1', name: 'Swallows U12' }, { id: 't2', organization_id: 'o1', name: 'Swallows U10' }],
    selectedOrganizationId: '',
    selectedTeamId: '',
    authorizedTeamCount: 2
  });
  assert.equal(multi.teamCards.value.length, 2);
  assert.equal(multi.bannerTitle.value, '2 Assigned Teams');

  const focused = CoachHome.setup({
    roster: [{ id: 'p1', team_id: 't1', team_name: 'Swallows U12', preferred_name: 'Ethan Chen', jersey: '12' }],
    organizations: [{ id: 'o1', name: 'Swallows Baseball Club' }],
    teams: [{ id: 't1', organization_id: 'o1', name: 'Swallows U12' }, { id: 't2', organization_id: 'o1', name: 'Swallows U10' }],
    selectedOrganizationId: '',
    selectedTeamId: 't1',
    authorizedTeamCount: 1
  });
  assert.equal(focused.teamCards.value.length, 0);
  assert.equal(focused.bannerTitle.value, 'Swallows U12');
});

test('ParentHome modern Stitch layout filters children, ranks newest stats/videos, and keeps calendar & AI Coach honest', async () => {
  const runtime = process.env.SDL004_VUE_RUNTIME;
  if (runtime) globalThis.Vue = await import(pathToFileURL(runtime).href);
  globalThis.window ??= { supabase: { createClient: () => ({}) } };
  const { ParentHome } = await import('../components/ParentHome.js');
  const { buildRecentUpdateEntries, summarizeSessionMetrics } = await import('../composables/useParentRecentUpdates.js');

  assert.equal(summarizeSessionMetrics({ exit_velo: 62, throwing_velo: 74, sprint_time: 3.8 }), 'Exit velo 62 km/h · Throwing 74 km/h');

  const ethan = { id: '11111111-1111-4111-8111-111111111111', preferred_name: 'Ethan Chan', jersey: '12', team_name: 'Swallows U8', position: 'P' };
  const lucas = { id: '22222222-2222-4222-8222-222222222222', preferred_name: 'Lucas Chan', jersey: '07', team_name: 'Swallows U6', position: 'OF' };
  const updates = [
    ...buildRecentUpdateEntries(ethan, {
      sessions: [{ id: 's1', session_date: '2026-12-10', exit_velo: 58 }, { id: 's2', session_date: '2026-12-18', exit_velo: 63, throwing_velo: 72 }],
      videos: [{ id: 'v1', player_id: ethan.id, category: 'batting', status: 'approved', created_at: '2026-12-19T01:00:00Z' }]
    }),
    ...buildRecentUpdateEntries(lucas, {
      sessions: [{ id: 's3', session_date: '2026-12-17', throwing_velo: 55 }],
      videos: []
    })
  ].sort((a, b) => b.sortAt - a.sortAt);

  assert.equal(updates.length, 3);
  assert.equal(updates[0].kind, 'video');
  assert.equal(updates[0].playerId, ethan.id);
  assert.equal(updates[1].kind, 'stats');
  assert.match(updates[1].title, /Exit velo 63 km\/h/);

  const emitted = [];
  const state = ParentHome.setup(
    { players: [ethan, lucas], loading: false, accountEmail: 'david.chan@example.invalid', recentUpdates: updates, recentUpdatesLoading: false },
    { emit: (evt, payload) => emitted.push([evt, payload]) }
  );
  assert.match(state.greetingHeading.value, /David$/);
  assert.equal(state.visiblePlayers.value.length, 2);
  assert.equal(state.filteredUpdates.value.length, 3);

  state.selectedChildId.value = lucas.id;
  assert.equal(state.visiblePlayers.value.length, 1);
  assert.equal(state.filteredUpdates.value.length, 1);
  assert.equal(state.filteredUpdates.value[0].playerId, lucas.id);

  state.openUpdate(updates[0]);
  state.openUpdate(updates[1]);
  assert.deepEqual(emitted.map(e => [e[0], e[1].id]), [['open-video', ethan.id], ['open-profile', ethan.id]]);

  // Template preserves honest states (no fake calendar events, no fake AI Coach insights, no external font CDN)
  assert.match(ParentHome.template, /Not Set Up/);
  assert.match(ParentHome.template, /Coming Soon/);
  assert.doesNotMatch(ParentHome.template, /Oakwood Field|Diamond 2|fonts\.googleapis\.com/);
});
