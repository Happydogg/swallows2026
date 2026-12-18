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
