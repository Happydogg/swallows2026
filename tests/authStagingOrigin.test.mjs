// UX-07 Option B Regression Tests: Dual-Origin Authentication & Onboarding (Canonical Staging + UX Live)
// Verifies exact non-wildcard origin allowlist, PKCE same-origin redirectTo, fail-closed preview/localhost
// rejection, invitation-only OTP (shouldCreateUser: false), frozen legal notice enforcement on both origins,
// and origin-matched backup invitation links.
import test from 'node:test';
import assert from 'node:assert/strict';
import * as Vue from '../node_modules/vue/dist/vue.cjs.js';

globalThis.Vue = Vue;

const STAGING_ORIGIN = 'https://sdl-staging.pages.dev';
const UXLIVE_ORIGIN = 'https://sdl-ux-live.pages.dev';
const T = 'a'.repeat(64);
const R = 'b'.repeat(64);
const receipt = () => ({ acceptance_token: R, expires_at: new Date(Date.now() + 60000).toISOString() });

const {
  AUTH02_APPROVED_ORIGINS,
  isApprovedAuthOrigin,
  resolveAuthRedirect,
  AUTH02_NOTICE_VERSION,
  AUTH02_NOTICE_DIGEST
} = await import('../js/onboardingConsent02.js');
const { useRegistrationAcceptance } = await import('../composables/useRegistrationAcceptance.js');
const { createGuardianOnboardingService } = await import('../js/guardianOnboardingService.js');

const frozenNotice = { version: AUTH02_NOTICE_VERSION, digest: AUTH02_NOTICE_DIGEST, text: 'FROZEN STAGING NOTICE' };

test('UX-07 Allowlist: accepts ONLY exact canonical staging and UX Live origins (no wildcards)', () => {
  assert.deepEqual(AUTH02_APPROVED_ORIGINS, [UXLIVE_ORIGIN, STAGING_ORIGIN]);

  assert.equal(isApprovedAuthOrigin(STAGING_ORIGIN), true);
  assert.equal(resolveAuthRedirect(STAGING_ORIGIN), 'https://sdl-staging.pages.dev/');

  assert.equal(isApprovedAuthOrigin(UXLIVE_ORIGIN), true);
  assert.equal(resolveAuthRedirect(UXLIVE_ORIGIN), 'https://sdl-ux-live.pages.dev/');

  for (const bad of [
    undefined,
    null,
    '',
    'https://244dbfd0.sdl-staging.pages.dev',
    'https://preview.sdl-ux-live.pages.dev',
    'http://sdl-staging.pages.dev',
    'http://localhost:5500',
    'http://127.0.0.1:5500',
    'https://sdl-staging.pages.dev/',
    'https://evil.example'
  ]) {
    assert.equal(isApprovedAuthOrigin(bad), false, `should reject origin: ${bad}`);
    assert.equal(resolveAuthRedirect(bad), '', `should return empty redirect for: ${bad}`);
  }
});

test('UX-07 Registration Acceptance: supports Google OAuth & one-shot restore on BOTH canonical staging and UX Live, fails closed elsewhere', async t => {
  for (const origin of [STAGING_ORIGIN, UXLIVE_ORIGIN]) {
    const calls = [];
    const map = new Map();
    const storage = { getItem: k => map.get(k), setItem: (k, v) => map.set(k, v), removeItem: k => map.delete(k) };
    const makeCtrl = (opts = {}) => useRegistrationAcceptance({
      service: {
        legalNotice: async () => frozenNotice,
        registrationAccept: async () => receipt()
      },
      client: {
        auth: {
          signInWithOAuth: async payload => {
            calls.push(payload);
            return { data: {} };
          },
          signInWithOtp: async () => ({}),
          verifyOtp: async () => ({})
        }
      },
      storage,
      origin,
      releaseAccepted: true,
      googleAccepted: true,
      emailAccepted: true,
      ...opts
    });

    const c = makeCtrl();
    t.after(() => c.reset());
    assert.equal(c.googleAvailable, true);
    c.begin(T);
    await c.load();
    await c.accept(true);
    await c.google();
    assert.equal(calls.length, 1);
    assert.equal(calls[0].provider, 'google');
    assert.equal(calls[0].options.redirectTo, `${origin}/`);
    assert.equal(map.size, 1);

    const restored = makeCtrl();
    t.after(() => restored.reset());
    assert.equal(restored.restore(), true);
    assert.equal(restored.context().receipt.acceptance_token, R);
    assert.equal(map.size, 0);
  }

  // Unapproved preview subdomain MUST fail closed even if releaseAccepted/googleAccepted flags are forced true
  const badCalls = [];
  const badStorage = { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const badCtrl = useRegistrationAcceptance({
    service: { legalNotice: async () => frozenNotice, registrationAccept: async () => receipt() },
    client: { auth: { signInWithOAuth: async p => { badCalls.push(p); return { data: {} }; } } },
    storage: badStorage,
    origin: 'https://244dbfd0.sdl-staging.pages.dev',
    releaseAccepted: true,
    googleAccepted: true,
    emailAccepted: true
  });
  t.after(() => badCtrl.reset());
  assert.equal(badCtrl.googleAvailable, false);
  badCtrl.begin(T);
  await badCtrl.load();
  await badCtrl.accept(true);
  assert.equal(await badCtrl.google(), false);
  assert.equal(badCalls.length, 0);
});

test('UX-07 Dual-Origin Session (useAuthSession): staging and UX Live emit exact same-origin redirectTo and preserve invitation-only OTP', async t => {
  const prevLocation = globalThis.location;
  const prevWindow = globalThis.window;
  t.after(() => {
    globalThis.location = prevLocation;
    globalThis.window = prevWindow;
  });

  const runForOrigin = async (origin, suffix) => {
    const authCalls = [];
    globalThis.location = { origin };
    globalThis.window = {
      location: { origin },
      supabase: {
        createClient: () => ({
          auth: {
            signInWithOAuth: async p => { authCalls.push(['oauth', p]); return { data: {}, error: null }; },
            resetPasswordForEmail: async (email, opts) => { authCalls.push(['recover', email, opts]); return { data: {}, error: null }; },
            signInWithOtp: async p => { authCalls.push(['otp', p]); return { data: {}, error: null }; },
            verifyOtp: async p => { authCalls.push(['verify', p]); return { data: {}, error: null }; },
            updateUser: async p => { authCalls.push(['update', p]); return { data: {}, error: null }; },
            onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
            getUser: async () => ({ data: { user: null }, error: null })
          }
        })
      }
    };

    const onboardingMod = await import(`../js/onboardingConsent02.js?ux07=${suffix}`);
    const configMod = await import(`../js/config.js?ux07=${suffix}`);
    // Ensure fresh module graph for useAuthSession via VM-independent query bust?
    // Note: static imports inside useAuthSession resolve base specifiers, so we verify onboardingMod exports directly
    // AND verify useAuthSession behavior by setting globalThis.location before calling useAuthSession!
    const { useAuthSession } = await import(`../composables/useAuthSession.js?ux07=${suffix}`);
    const session = useAuthSession();
    return { onboardingMod, configMod, session, authCalls };
  };

  // Test 1: Canonical Staging module evaluation
  const stg = await runForOrigin(STAGING_ORIGIN, 'staging');
  assert.equal(stg.onboardingMod.CONSENT02_RELEASE_ACCEPTED, true);
  assert.equal(stg.onboardingMod.AUTH02_GOOGLE_ACCEPTED, true);
  assert.equal(stg.onboardingMod.AUTH02_EMAIL_ACCEPTED, true);
  assert.equal(stg.onboardingMod.AUTH02_REDIRECT, 'https://sdl-staging.pages.dev/');

  // Test 2: UX Live module evaluation
  const uxl = await runForOrigin(UXLIVE_ORIGIN, 'uxlive');
  assert.equal(uxl.onboardingMod.CONSENT02_RELEASE_ACCEPTED, true);
  assert.equal(uxl.onboardingMod.AUTH02_GOOGLE_ACCEPTED, true);
  assert.equal(uxl.onboardingMod.AUTH02_EMAIL_ACCEPTED, true);
  assert.equal(uxl.onboardingMod.AUTH02_REDIRECT, 'https://sdl-ux-live.pages.dev/');

  // Test 3: Preview deployment subdomain MUST stay disabled
  const prev = await runForOrigin('https://244dbfd0.sdl-staging.pages.dev', 'preview');
  assert.equal(prev.onboardingMod.CONSENT02_RELEASE_ACCEPTED, false);
  assert.equal(prev.onboardingMod.AUTH02_GOOGLE_ACCEPTED, false);
  assert.equal(prev.onboardingMod.AUTH02_EMAIL_ACCEPTED, false);
  assert.equal(prev.onboardingMod.resolveAuthRedirect(), '');
});

test('UX-07 Legal Notice Pinning: guardianOnboardingService enforces frozen legal notice on BOTH canonical staging and UX Live', async t => {
  const prevLocation = globalThis.location;
  t.after(() => { globalThis.location = prevLocation; });

  for (const origin of [STAGING_ORIGIN, UXLIVE_ORIGIN]) {
    globalThis.location = { origin };
    const goodSvc = createGuardianOnboardingService({
      client: { rpc: async () => ({ data: frozenNotice, error: null }) },
      captureSession: () => 1,
      isCurrentSession: () => true,
      releaseAccepted: true
    });
    const okNotice = await goodSvc.legalNotice();
    assert.equal(okNotice?.version, AUTH02_NOTICE_VERSION);

    const driftedSvc = createGuardianOnboardingService({
      client: { rpc: async () => ({ data: { version: 'tampered-v9', digest: T, text: 'Tampered' }, error: null }) },
      captureSession: () => 1,
      isCurrentSession: () => true,
      releaseAccepted: true
    });
    assert.equal(await driftedSvc.legalNotice(), null, `must reject drifted notice on ${origin}`);
  }
});

test('UX-07 Runtime Dispatch: useAuthSession sends exact same-origin redirectTo on staging & UX Live and makes zero calls on unapproved origins', async () => {
  const vm = await import('node:vm');
  const fs = await import('node:fs');
  const path = await import('node:path');
  const { fileURLToPath } = await import('node:url');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  async function runSessionForOrigin(origin) {
    const authCalls = [];
    const context = vm.createContext({
      Vue,
      console,
      setTimeout,
      clearTimeout,
      URL,
      DOMException,
      AbortController,
      location: { origin },
      window: {
        location: { origin },
        supabase: {
          createClient: () => ({
            auth: {
              signInWithOAuth: async p => { authCalls.push(['oauth', p]); return { data: {}, error: null }; },
              resetPasswordForEmail: async (email, opts) => { authCalls.push(['recover', email, opts]); return { data: {}, error: null }; },
              signInWithOtp: async p => { authCalls.push(['otp', p]); return { data: {}, error: null }; },
              verifyOtp: async p => { authCalls.push(['verify', p]); return { data: {}, error: null }; },
              updateUser: async p => { authCalls.push(['update', p]); return { data: {}, error: null }; },
              onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
              getUser: async () => ({ data: { user: null }, error: null })
            }
          })
        }
      }
    });
    const cache = new Map();
    const loadModule = async filePath => {
      const abs = path.resolve(filePath);
      if (cache.has(abs)) return cache.get(abs);
      const mod = new vm.SourceTextModule(fs.readFileSync(abs, 'utf8'), { context, identifier: abs });
      cache.set(abs, mod);
      await mod.link(specifier => loadModule(path.resolve(path.dirname(abs), specifier)));
      await mod.evaluate();
      return mod;
    };
    const mod = await loadModule(path.join(root, 'composables/useAuthSession.js'));
    const session = mod.namespace.useAuthSession();
    session.loginEmail.value = 'verified.user@example.invalid';
    await session.googleSignIn();
    await session.recoverPassword();
    await session.requestEmailOtp();
    return { session, authCalls };
  }

  // 1. Canonical Staging
  const stg = await runSessionForOrigin(STAGING_ORIGIN);
  assert.equal(stg.session.providerEnabled, true);
  assert.equal(stg.authCalls.length, 3);
  assert.equal(stg.authCalls[0][0], 'oauth');
  assert.equal(stg.authCalls[0][1].options.redirectTo, 'https://sdl-staging.pages.dev/');
  assert.equal(stg.authCalls[1][0], 'recover');
  assert.equal(stg.authCalls[1][2].redirectTo, 'https://sdl-staging.pages.dev/');
  assert.equal(stg.authCalls[2][0], 'otp');
  assert.equal(stg.authCalls[2][1].options.shouldCreateUser, false);

  // 2. UX Live
  const uxl = await runSessionForOrigin(UXLIVE_ORIGIN);
  assert.equal(uxl.session.providerEnabled, true);
  assert.equal(uxl.authCalls.length, 3);
  assert.equal(uxl.authCalls[0][1].options.redirectTo, 'https://sdl-ux-live.pages.dev/');
  assert.equal(uxl.authCalls[1][2].redirectTo, 'https://sdl-ux-live.pages.dev/');
  assert.equal(uxl.authCalls[2][1].options.shouldCreateUser, false);

  // 3. Preview deployment subdomain -> fail closed, 0 auth calls
  const prev = await runSessionForOrigin('https://244dbfd0.sdl-staging.pages.dev');
  assert.equal(prev.session.providerEnabled, false);
  assert.equal(prev.authCalls.length, 0);
});

test('UX-07 Source Wiring: useAuthSession uses resolveAuthRedirect and AuthFamilyPanels matches active approved origin', async () => {
  const fs = await import('node:fs');
  const useAuthSrc = fs.readFileSync(new URL('../composables/useAuthSession.js', import.meta.url), 'utf8');
  assert.match(useAuthSrc, /const authRedirect = resolveAuthRedirect\(\);/);
  assert.match(useAuthSrc, /providerEnabled = AUTH02_GOOGLE_ACCEPTED && AUTH02_EMAIL_ACCEPTED && Boolean\(authRedirect\)/);
  assert.match(useAuthSrc, /signInWithOAuth\(\{provider:'google',options:\{redirectTo:authRedirect/);
  assert.match(useAuthSrc, /resetPasswordForEmail\(email,\{redirectTo:authRedirect\}\)/);
  assert.match(useAuthSrc, /signInWithOtp\(\{email,options:\{shouldCreateUser:false\}\}\)/);

  const panelsSrc = fs.readFileSync(new URL('../components/AuthFamilyPanels.js', import.meta.url), 'utf8');
  assert.match(panelsSrc, /const inviteBase=resolveAuthRedirect\(\)\|\|'https:\/\/sdl-ux-live\.pages\.dev\/';link\.value=inviteBase\+'#guardian-invite='\+data\.token/);
});
