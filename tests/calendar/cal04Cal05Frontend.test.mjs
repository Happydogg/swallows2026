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
const { createCalendarFixture } = await import('./fixture.mjs');
const { CALENDAR_FEATURES_ENABLED } = await import('../../js/config.js');
const {
  createCalendarService,
  formatEventSchedule,
  groupEventsByDate,
  parseRetryAt,
  isValidUuid
} = await import('../../js/calendarService.js');
const { useCalendarWorkspace } = await import('../../composables/useCalendarWorkspace.js');
const { CalendarHomeWidget } = await import('../../components/CalendarHomeWidget.js');
const { TeamCalendarPanel } = await import('../../components/TeamCalendarPanel.js');
const { TeamCalendarSettings } = await import('../../components/TeamCalendarSettings.js');
const { ParentHome } = await import('../../components/ParentHome.js');
const { CoachHome } = await import('../../components/CoachHome.js');
const { ManagedRoster } = await import('../../components/ManagedRoster.js');

function createAuthStub(userId = 'user-1') {
  let version = 1;
  const authUser = Vue.ref({ id: userId, email: 'test@example.com' });
  const authError = Vue.ref('');
  return {
    authUser,
    authError,
    captureIdentity: () => ({ version, userId: authUser.value?.id || '' }),
    isCurrentIdentity: id => Boolean(id?.userId) && id.version === version && id.userId === authUser.value?.id,
    invalidate() {
      version++;
      authUser.value = null;
    },
    switchUser(nextId) {
      version++;
      authUser.value = { id: nextId, email: `${nextId}@example.com` };
    }
  };
}

test('CAL-04/05 feature flag stays disabled on hosted environments and no Google APIs or fixture leak into production source', () => {
  assert.equal(CALENDAR_FEATURES_ENABLED, false);
  const prodDirs = ['js', 'composables', 'components', 'utils'];
  for (const dir of prodDirs) {
    const absDir = path.join(repoRoot, dir);
    for (const entry of fs.readdirSync(absDir)) {
      if (!entry.endsWith('.js')) continue;
      const content = fs.readFileSync(path.join(absDir, entry), 'utf8');
      assert.doesNotMatch(content, /googleapis\.com|accounts\.google\.com\/o\/oauth2/i, `Google API reference found in ${dir}/${entry}`);
      assert.doesNotMatch(content, /calendar\/fixture\.mjs|createCalendarFixture/i, `Dev fixture imported in ${dir}/${entry}`);
    }
  }
});

test('formatEventSchedule renders timed events in sourceTimeZone and all-day events with exclusive end dates', () => {
  const timed = formatEventSchedule({
    id: '01000000-0000-4000-8000-000000000003',
    teamId: '01000000-0000-4000-8000-000000000001',
    title: 'Minor Practice',
    location: 'Diamond A',
    kind: 'default',
    allDay: false,
    sourceTimeZone: 'Asia/Hong_Kong',
    startsAt: '2026-12-19T03:00:00+00:00',
    endsAt: '2026-12-19T05:00:00+00:00',
    startDate: null,
    endDateExclusive: null
  }, { serverTime: '2026-12-19T03:30:00+00:00' });

  assert.equal(timed.dateKey, '2026-12-19');
  assert.equal(timed.isAllDay, false);
  assert.equal(timed.isOngoing, true);
  assert.match(timed.timeLabel, /11:00\s*AM.*1:00\s*PM/);

  const singleAllDay = formatEventSchedule({
    id: '01000000-0000-4000-8000-000000000004',
    teamId: '01000000-0000-4000-8000-000000000001',
    title: 'Tournament',
    location: null,
    kind: 'default',
    allDay: true,
    sourceTimeZone: 'Asia/Hong_Kong',
    startsAt: null,
    endsAt: null,
    startDate: '2026-12-20',
    endDateExclusive: '2026-12-21'
  }, { serverTime: '2026-12-19T02:00:00+00:00' });

  assert.equal(singleAllDay.dateKey, '2026-12-20');
  assert.equal(singleAllDay.isAllDay, true);
  assert.equal(singleAllDay.isMultiDay, false);
  assert.equal(singleAllDay.timeLabel, 'All day');

  const multiAllDay = formatEventSchedule({
    id: '01000000-0000-4000-8000-000000000005',
    teamId: '01000000-0000-4000-8000-000000000001',
    title: 'Winter Classic',
    location: 'Main Stadium',
    kind: 'default',
    allDay: true,
    sourceTimeZone: 'Asia/Hong_Kong',
    startsAt: null,
    endsAt: null,
    startDate: '2026-12-20',
    endDateExclusive: '2026-12-23'
  }, { serverTime: '2026-12-19T02:00:00+00:00' });

  assert.equal(multiAllDay.isMultiDay, true);
  assert.equal(multiAllDay.timeLabel, 'All day · Dec 20 – Dec 22');

  const groups = groupEventsByDate([
    {
      id: '01000000-0000-4000-8000-000000000003',
      teamId: '01000000-0000-4000-8000-000000000001',
      title: 'Minor Practice',
      location: 'Diamond A',
      kind: 'default',
      allDay: false,
      sourceTimeZone: 'Asia/Hong_Kong',
      startsAt: '2026-12-19T03:00:00+00:00',
      endsAt: '2026-12-19T05:00:00+00:00',
      startDate: null,
      endDateExclusive: null
    },
    {
      id: '01000000-0000-4000-8000-000000000004',
      teamId: '01000000-0000-4000-8000-000000000001',
      title: 'Tournament',
      location: null,
      kind: 'default',
      allDay: true,
      sourceTimeZone: 'Asia/Hong_Kong',
      startsAt: null,
      endsAt: null,
      startDate: '2026-12-20',
      endDateExclusive: '2026-12-21'
    }
  ], {
    teamsById: { '01000000-0000-4000-8000-000000000001': { teamName: 'Swallows test' } },
    serverTime: '2026-12-19T02:00:00+00:00'
  });

  assert.equal(groups.length, 2);
  assert.match(groups[0].heading, /^Today · Sat, Dec 19, 2026$/);
  assert.match(groups[1].heading, /^Tomorrow · Sun, Dec 20, 2026$/);
  assert.equal(parseRetryAt('{"retryAt":"2026-12-19T02:05:00+00:00"}'), '2026-12-19T02:05:00+00:00');
  assert.equal(parseRetryAt('not-json'), null);
});

test('CAL-04 Home enforces explicit workspace team subsets, caps at 3 events, and isolates Family, Coach, and Platform Admin', async () => {
  const calls = [];
  const familyTeam = '01000000-0000-4000-8000-000000000001';
  const coachTeam = '02000000-0000-4000-8000-000000000002';
  const customClient = {
    async rpc(name, args) {
      calls.push({ name, args });
      const ids = args.p_team_ids || [];
      return {
        status: 200,
        error: null,
        data: {
          schemaVersion: 1,
          serverTime: '2026-12-19T02:00:00+00:00',
          teams: ids.map(id => ({
            teamId: id,
            teamName: id === familyTeam ? 'Swallows U10' : 'Swallows U14',
            state: 'ready',
            lastSuccessfulAt: '2026-12-19T01:00:00+00:00',
            coverageEnd: '2027-06-17T01:00:00+00:00',
            refreshInProgress: false
          })),
          events: [1, 2, 3, 4].map(n => ({
            id: `01000000-0000-4000-8000-00000000001${n}`,
            teamId: ids[0],
            title: `${ids[0] === familyTeam ? 'Family' : 'Coach'} Event ${n}`,
            location: `Field ${n}`,
            kind: 'default',
            allDay: false,
            sourceTimeZone: 'Asia/Hong_Kong',
            startsAt: `2026-12-19T0${n + 2}:00:00+00:00`,
            endsAt: `2026-12-19T0${n + 3}:00:00+00:00`,
            startDate: null,
            endDateExclusive: null
          })),
          nextCursor: null
        }
      };
    }
  };

  const auth = createAuthStub('dual-role-user');
  const workspaceMode = Vue.ref('family');
  const activeTab = Vue.ref('home');
  const cal = useCalendarWorkspace({
    auth,
    workspaceMode,
    activeTab,
    familyTeamIds: Vue.computed(() => [familyTeam, familyTeam]),
    coachTeamIds: Vue.computed(() => [coachTeam]),
    enabled: true,
    service: createCalendarService({ client: customClient }),
    pollIntervalMs: 0
  });

  await cal.loadHome();
  assert.deepEqual(calls.at(-1), { name: 'sdl_calendar_home', args: { p_team_ids: [familyTeam] } });
  assert.equal(cal.homeEvents.value.length, 3);
  assert.equal(cal.homeEvents.value[0].title, 'Family Event 1');

  // Switch to Coach workspace: must send ONLY coachTeam, never mix familyTeam
  workspaceMode.value = 'coach';
  await cal.loadHome();
  assert.deepEqual(calls.at(-1), { name: 'sdl_calendar_home', args: { p_team_ids: [coachTeam] } });
  assert.equal(cal.homeEvents.value.length, 3);
  assert.equal(cal.homeEvents.value[0].title, 'Coach Event 1');

  // Switch to Platform Admin workspace: ZERO calendar calls and cleared state
  const callCountBeforePlatform = calls.length;
  workspaceMode.value = 'platform';
  const platformRes = await cal.loadHome();
  assert.equal(platformRes, false);
  assert.equal(calls.length, callCountBeforePlatform);
  assert.equal(cal.homeEvents.value.length, 0);

  // Disabled feature flag makes ZERO calls
  const disabledCal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('home'),
    familyTeamIds: Vue.computed(() => [familyTeam]),
    enabled: false,
    service: createCalendarService({ client: customClient }),
    pollIntervalMs: 0
  });
  assert.equal(await disabledCal.loadHome(), false);
  assert.equal(calls.length, callCountBeforePlatform);
});

test('CAL-04 Team Hub supports cursor paging, restarts cleanly at page 1 on 409 snapshot replacement, and preserves stale/empty states', async () => {
  const fixture = createCalendarFixture({ state: 'ready', access: 'guardian' });
  const auth = createAuthStub('guardian-1');
  const cal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('team'),
    enabled: true,
    service: createCalendarService({ client: fixture }),
    teamPageSize: 1,
    pollIntervalMs: 0
  });

  // Page 1 (limit 1 -> 1 event + nextCursor)
  await cal.loadTeam(fixture.teamId);
  assert.equal(cal.teamEvents.value.length, 1);
  assert.equal(cal.teamEvents.value[0].title, 'Minor Practice');
  assert.ok(cal.teamNextCursor.value);

  // Page 2 normal append
  await cal.loadMoreTeam();
  assert.equal(cal.teamEvents.value.length, 2);
  assert.equal(cal.teamEvents.value[1].title, 'Tournament');
  assert.equal(cal.teamNextCursor.value, null);

  // Now simulate 409 snapshot replaced during pagination -> restarts at page 1
  await cal.loadTeam(fixture.teamId);
  assert.equal(cal.teamEvents.value.length, 1);
  fixture.replaceSnapshot();
  const recovered = await cal.loadMoreTeam();
  assert.equal(recovered, true);
  assert.equal(cal.teamEvents.value.length, 1);
  assert.equal(cal.teamEvents.value[0].title, 'Minor Practice');
  assert.match(cal.teamNotice.value, /Reloaded from page 1/i);

  // Stale state keeps last verified events visible
  const staleFixture = createCalendarFixture({ state: 'stale', access: 'guardian' });
  const staleCal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('team'),
    enabled: true,
    service: createCalendarService({ client: staleFixture }),
    pollIntervalMs: 0
  });
  await staleCal.loadTeam(staleFixture.teamId);
  assert.equal(staleCal.teamMeta.value.state, 'stale');
  assert.equal(staleCal.teamEvents.value.length, 2);
});

test('CAL-05 Team Settings enforces opaque bindings, versioned configure/disconnect, idempotent request retries, 409 reload, and 429 cooldown', async () => {
  const fixture = createCalendarFixture({ state: 'not_configured', access: 'manager' });
  const recordedRequests = [];
  let failNextConfigureOnce = false;
  const wrappedClient = {
    async rpc(name, args) {
      recordedRequests.push({ name, args: structuredClone(args) });
      if (name === 'sdl_calendar_configure' && failNextConfigureOnce) {
        failNextConfigureOnce = false;
        return { data: null, error: { code: '503', message: 'Transient network failure' }, status: 503 };
      }
      return fixture.rpc(name, args);
    }
  };

  let fakeNow = Date.parse('2026-12-19T02:00:00+00:00');
  const auth = createAuthStub('manager-1');
  const cal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('manager'),
    activeTab: Vue.ref('team'),
    managedRole: Vue.computed(() => 'manager'),
    enabled: true,
    service: createCalendarService({ client: wrappedClient }),
    now: () => fakeNow,
    pollIntervalMs: 0
  });

  // Load initial not_configured settings
  await cal.loadSettings(fixture.teamId);
  assert.equal(cal.settingsVersion.value, '0');
  assert.equal(cal.settingsBindingId.value, null);
  assert.equal(cal.settingsBindingChoices.value.length, 1);

  // Transient network failure -> retry reuses EXACT p_request_id!
  failNextConfigureOnce = true;
  const firstTry = await cal.configureCalendar(fixture.bindingId);
  assert.equal(firstTry, false);
  const firstReqId = recordedRequests.at(-1).args.p_request_id;
  assert.ok(isValidUuid(firstReqId));

  const secondTry = await cal.configureCalendar(fixture.bindingId);
  assert.equal(secondTry, true);
  assert.equal(recordedRequests.at(-1).args.p_request_id, firstReqId);
  assert.equal(recordedRequests.at(-1).args.p_expected_version, '0');
  assert.equal(cal.settingsVersion.value, '1');
  assert.equal(cal.settingsBindingId.value, fixture.bindingId);
  assert.equal(cal.settingsTeamMeta.value.state, 'syncing');

  // Manual refresh succeeds and starts 5-minute cooldown
  const refreshed = await cal.refreshCalendar();
  assert.equal(refreshed, true);
  assert.equal(cal.isRefreshCooldownActive.value, true);
  assert.equal(cal.cooldownRemainingSeconds.value, 300);
  assert.equal(cal.settingsRetryAt.value, '2026-12-19T02:05:00+00:00');

  // Attempting refresh during cooldown is blocked client-side
  const blockedDuringCooldown = await cal.refreshCalendar();
  assert.equal(blockedDuringCooldown, false);

  // Simulate server 429 cooldown response (after client clock passes stale timestamp)
  fakeNow = Date.parse('2026-12-19T02:06:00+00:00');
  cal.settingsRetryAt.value = null;
  const hit429 = await cal.refreshCalendar();
  assert.equal(hit429, false);
  assert.equal(cal.settingsRetryAt.value, '2026-12-19T02:05:00+00:00');
  assert.match(cal.settingsError.value, /cooldown/i);

  // Simulate 409 version conflict -> reloads settings and does NOT auto-replay
  cal.settingsVersion.value = '0'; // stale local version
  const conflict = await cal.configureCalendar(null);
  assert.equal(conflict, false);
  assert.equal(cal.settingsVersion.value, '1'); // reloaded fresh version!
  assert.equal(cal.settingsBindingId.value, fixture.bindingId); // NOT disconnected automatically!
  assert.match(cal.settingsError.value, /changed in another session/i);

  // Explicit user disconnect with reloaded version succeeds
  const disconnected = await cal.configureCalendar(null);
  assert.equal(disconnected, true);
  assert.equal(cal.settingsBindingId.value, null);
  assert.equal(cal.settingsTeamMeta.value.state, 'disconnected');
  assert.equal(cal.settingsVersion.value, '2');
});

test('401, 403, and late responses after scope or identity change never leak Calendar data', async () => {
  // 401 signed_out triggers onUnauthorized and clears data
  let unauthCount = 0;
  const signedOutFixture = createCalendarFixture({ state: 'ready', access: 'signed_out' });
  const auth = createAuthStub('user-1');
  const unauthCal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('home'),
    familyTeamIds: Vue.computed(() => [signedOutFixture.teamId]),
    enabled: true,
    service: createCalendarService({ client: signedOutFixture }),
    onUnauthorized: () => { unauthCount++; },
    pollIntervalMs: 0
  });
  assert.equal(await unauthCal.loadHome(), false);
  assert.equal(unauthCal.homeAuthRequired.value, true);
  assert.equal(unauthCal.homeEvents.value.length, 0);
  assert.equal(unauthCount, 1);

  // 403 coach trying to open settings clears state and triggers onForbidden
  let forbiddenCount = 0;
  const coachFixture = createCalendarFixture({ state: 'ready', access: 'coach' });
  const forbidCal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('manager'),
    activeTab: Vue.ref('team'),
    managedRole: Vue.computed(() => 'manager'),
    enabled: true,
    service: createCalendarService({ client: coachFixture }),
    onForbidden: () => { forbiddenCount++; },
    pollIntervalMs: 0
  });
  assert.equal(await forbidCal.loadSettings(coachFixture.teamId), false);
  assert.equal(forbidCal.settingsDenied.value, true);
  assert.equal(forbidCal.settingsBindingChoices.value.length, 0);
  assert.equal(forbiddenCount, 1);

  // Late response after identity change is discarded
  let resolveLate;
  const slowClient = {
    rpc: () => new Promise(resolve => { resolveLate = resolve; })
  };
  const lateAuth = createAuthStub('user-A');
  const lateCal = useCalendarWorkspace({
    auth: lateAuth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('home'),
    familyTeamIds: Vue.computed(() => [coachFixture.teamId]),
    enabled: true,
    service: createCalendarService({ client: slowClient }),
    pollIntervalMs: 0
  });
  const pending = lateCal.loadHome();
  lateAuth.switchUser('user-B');
  resolveLate(await coachFixture.rpc('sdl_calendar_home', { p_team_ids: [coachFixture.teamId] }));
  assert.equal(await pending, false);
  assert.equal(lateCal.homeEvents.value.length, 0);
});

test('Vue 3 SSR renders ParentHome, CoachHome, TeamCalendarPanel, and TeamCalendarSettings cleanly and escapes plain text', async () => {
  const fixture = createCalendarFixture({ state: 'ready', access: 'manager' });
  const xssClient = {
    async rpc(name, args) {
      const res = await fixture.rpc(name, args);
      if (res.data?.events?.length) {
        res.data.events[0].title = '<img src=x onerror=alert(1)> Minor Practice';
        res.data.events[0].location = '<script>bad()</script> Diamond 2';
      }
      return res;
    }
  };

  const auth = createAuthStub('dual-1');
  const cal = useCalendarWorkspace({
    auth,
    workspaceMode: Vue.ref('family'),
    activeTab: Vue.ref('home'),
    familyTeamIds: Vue.computed(() => [fixture.teamId]),
    coachTeamIds: Vue.computed(() => [fixture.teamId]),
    managedRole: Vue.computed(() => 'manager'),
    enabled: true,
    service: createCalendarService({ client: xssClient }),
    pollIntervalMs: 0
  });

  await cal.loadHome();
  await cal.loadTeam(fixture.teamId);
  await cal.loadSettings(fixture.teamId);

  const warnings = [];
  const createSafeApp = (comp, props) => {
    const app = Vue.createSSRApp(comp, props);
    app.config.warnHandler = msg => warnings.push(msg);
    return app;
  };

  // 1. ParentHome with Calendar enabled
  const parentHtml = await renderToString(createSafeApp(ParentHome, {
    players: [{ id: 'p1', preferred_name: 'Ethan Chan', jersey: '12', team_name: 'Swallows test', team_id: fixture.teamId }],
    accountEmail: 'parent@example.com',
    calendarEnabled: true,
    calendarController: cal
  }));
  assert.match(parentHtml, /Practice &amp; Game Calendar/);
  assert.match(parentHtml, /Minor Practice/);
  assert.match(parentHtml, /Tournament/);
  assert.match(parentHtml, /All day/);
  assert.match(parentHtml, /Diamond 2/);
  assert.doesNotMatch(parentHtml, /<script>bad\(\)<\/script>/);
  assert.doesNotMatch(parentHtml, /<img src=x onerror=alert\(1\)>/);

  // 2. ParentHome with Calendar disabled preserves honest Not Set Up card
  const parentDisabledHtml = await renderToString(createSafeApp(ParentHome, {
    players: [{ id: 'p1', preferred_name: 'Ethan Chan', jersey: '12', team_name: 'Swallows test' }],
    calendarEnabled: false
  }));
  assert.match(parentDisabledHtml, /Not Set Up/);
  assert.match(parentDisabledHtml, /Schedule not yet connected/);

  // 3. CoachHome with Calendar enabled
  const coachHtml = await renderToString(createSafeApp(CoachHome, {
    roster: [{ id: 'p1', team_id: fixture.teamId, team_name: 'Swallows test', preferred_name: 'Ethan Chan', jersey: '12' }],
    teams: [{ id: fixture.teamId, organization_id: 'org-1', name: 'Swallows test' }],
    organizations: [{ id: 'org-1', name: 'Swallows Baseball Club' }],
    calendarEnabled: true,
    calendarController: cal
  }));
  assert.match(coachHtml, /Swallows test Upcoming Schedule/);
  assert.match(coachHtml, /Minor Practice/);

  // 4. TeamCalendarPanel full schedule
  const teamScheduleHtml = await renderToString(createSafeApp(TeamCalendarPanel, {
    controller: cal,
    teams: [{ id: fixture.teamId, name: 'Swallows test' }],
    selectedTeamId: fixture.teamId,
    canManage: true
  }));
  assert.match(teamScheduleHtml, /Swallows test Schedule/);
  assert.match(teamScheduleHtml, /Today · Sat, Dec 19, 2026/);
  assert.match(teamScheduleHtml, /Tomorrow · Sun, Dec 20, 2026/);
  assert.match(teamScheduleHtml, /Coverage through/);
  assert.match(teamScheduleHtml, /Calendar settings/);

  // 5. ManagedRoster with Team Settings open renders CAL-05 TeamCalendarSettings
  const managedHtml = await renderToString(createSafeApp(ManagedRoster, {
    controller: {
      role: Vue.ref('manager'),
      organizationId: Vue.ref('org-1'),
      teamId: Vue.ref(fixture.teamId),
      organizations: Vue.ref([{ id: 'org-1', name: 'Swallows Baseball Club' }]),
      teams: Vue.ref([{ id: fixture.teamId, name: 'Swallows test' }]),
      rows: Vue.ref([]),
      nextAfter: Vue.ref(null),
      loading: Vue.ref(false),
      error: Vue.ref(''),
      denied: Vue.ref(false),
      writeBusy: Vue.ref(false),
      writeError: Vue.ref(''),
      writeNotice: Vue.ref(''),
      pendingChange: Vue.ref(null),
      registrationOpen: Vue.ref(false),
      registration: Vue.ref({ teamId: '', name: '', jersey: '', reason: '' })
    },
    staffController: {
      teamSettingsOpen: Vue.ref(true),
      teamSettingsBusy: Vue.ref(false),
      teamSettingsError: Vue.ref(''),
      teamSettingsNotice: Vue.ref(''),
      teamSettingsRefreshFailed: Vue.ref(false),
      teamSettings: Vue.ref({ teamId: fixture.teamId, originalName: 'Swallows test', name: 'Swallows test', archive: false, archiveConfirmed: false, reason: '' }),
      saveTeamSettings: () => {},
      cancelTeamSettings: () => {},
      openTeamSettings: () => {}
    },
    calendarEnabled: true,
    calendarController: cal,
    section: 'roster'
  }));
  assert.match(managedHtml, /Team Calendar/);
  assert.match(managedHtml, /Approved calendar/);
  assert.match(managedHtml, /Last synchronized/);
  assert.match(managedHtml, /Refresh now/);
  assert.match(managedHtml, /Disconnect/);
  assert.match(managedHtml, /Schedule/);

  assert.deepEqual(warnings, []);
});
