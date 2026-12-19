import assert from 'node:assert/strict';
import test from 'node:test';
import { calendarScope, createGoogleProvider, createImpersonatedTokenProvider } from '../backend/calendar/googleCalendar.mjs';
import { createDispatcher, dispatchCronUtc, scheduledSlot, snapshotCronUtc } from '../backend/calendar/runner.mjs';
import { createCalendarFixture } from '../docs/calendar/fixture.mjs';

const window = { timeMin: '2026-12-19T00:00:00Z', timeMax: '2027-06-17T00:00:00Z' };
const job = { teamId: 'fixture-team', version: '7', lease: 'fixture-lease', calendarId: 'test@example.invalid', ...window };
const timed = {
  id: 'recurring-instance-id', summary: 'Minor Practice ', status: 'confirmed', eventType: 'default',
  start: { dateTime: '2026-12-19T11:00:00+08:00' }, end: { dateTime: '2026-12-19T13:00:00+08:00' },
  location: 'Diamond 2 https://secret.example.invalid/a operator@example.invalid',
  attendees: [{ email: 'fixture@example.invalid' }], description: 'Not part of the snapshot',
};
const allDay = {
  id: 'all-day', summary: 'Tournament', status: 'confirmed',
  start: { date: '2026-12-20' }, end: { date: '2026-12-21' },
};

function mockGoogle(...pages) {
  const requests = [];
  async function fetcher(url, options) {
    requests.push({ url: new URL(url), ...options });
    if (requests.length === 1) return Response.json({ accessToken: 'calendar-token' });
    assert.ok(pages.length, 'Unexpected Calendar request');
    const next = pages.shift();
    return next instanceof Response ? next : Response.json(next);
  }
  return {
    requests,
    provider: createGoogleProvider({
      fetcher,
      getCalendarAccessToken: createImpersonatedTokenProvider({
        fetcher, getWorkloadAccessToken: async () => 'iam-token',
      }),
    }),
  };
}

function mockJobs({ publish = true, value = job } = {}) {
  const calls = [];
  return {
    calls,
    async schedule(slot) { calls.push(['schedule', slot]); return 1; },
    async claim() { calls.push(['claim']); return value; },
    async finish(result) { calls.push(['finish', result]); return publish; },
  };
}

test('keyless consumer publishes one complete, normalized snapshot after all reader pages', async () => {
  const google = mockGoogle(
    { accessRole: 'reader', items: [timed], nextPageToken: 'second' },
    { accessRole: 'reader', items: [allDay, { id: 'cancelled', status: 'cancelled' }] },
  );
  const jobs = mockJobs();
  const run = createDispatcher({
    jobs, provider: google.provider, scheduled: true, clock: () => Date.parse('2026-12-19T06:03:00Z'),
  });
  assert.deepEqual(await run(), { scheduledCount: 1, outcome: 'published' });
  const [mint, first, second] = google.requests;
  assert.equal(mint.url.host, 'iamcredentials.googleapis.com');
  assert.match(mint.url.pathname, /sdl-calendar-reader@swallows-datalab\.iam\.gserviceaccount\.com:generateAccessToken$/);
  assert.deepEqual(JSON.parse(mint.body), { scope: [calendarScope], lifetime: '600s' });
  assert.equal(mint.headers.Authorization, 'Bearer iam-token');
  assert.equal(first.url.host, 'www.googleapis.com');
  assert.equal(first.headers.Authorization, 'Bearer calendar-token');
  assert.equal(first.url.searchParams.get('singleEvents'), 'true');
  assert.equal(first.url.searchParams.get('timeZone'), 'Asia/Hong_Kong');
  assert.equal(second.url.searchParams.get('pageToken'), 'second');
  assert.deepEqual(jobs.calls.slice(0, 2), [['schedule', '2026-12-19T06:00:00.000Z'], ['claim']]);
  assert.deepEqual(jobs.calls[2], ['finish', {
    p_team: job.teamId, p_version: job.version, p_lease: job.lease,
    p_events: [
      {
        id: timed.id, title: 'Minor Practice', location: 'Diamond 2', kind: 'default',
        allDay: false, startsAt: timed.start.dateTime, endsAt: timed.end.dateTime,
        startDate: null, endDateExclusive: null,
      },
      {
        id: allDay.id, title: 'Tournament', location: null, kind: null,
        allDay: true, startsAt: null, endsAt: null,
        startDate: '2026-12-20', endDateExclusive: '2026-12-21',
      },
    ],
  }]);
});

test('partial pagination, permission loss, and invalid data never publish a snapshot', async () => {
  for (const [secondPage, expected] of [
    [new Response(null, { status: 503 }), 'temporary'],
    [new Response(null, { status: 404 }), 'source_lost'],
    [{ accessRole: 'writer', items: [] }, 'source_lost'],
    [{ accessRole: 'reader', nextPageToken: 'second' }, 'invalid'],
    [{ accessRole: 'reader', items: [{ ...timed, id: 'bad', end: { date: '2027-12-20' } }] }, 'invalid'],
  ]) {
    const google = mockGoogle({ accessRole: 'reader', items: [timed], nextPageToken: 'second' }, secondPage);
    const jobs = mockJobs();
    const result = await createDispatcher({ jobs, provider: google.provider })();
    assert.equal(result.outcome, expected);
    assert.deepEqual(jobs.calls[1], ['finish', {
      p_team: job.teamId, p_version: job.version, p_lease: job.lease, p_failure: expected,
    }]);
  }
});

test('the runner reports a lost lease without retrying or overwriting a newer connection', async () => {
  const jobs = mockJobs({ publish: false });
  const run = createDispatcher({ jobs, provider: async () => [timed] });
  assert.deepEqual(await run(), { scheduledCount: 0, outcome: 'superseded' });
  assert.equal(jobs.calls.length, 2);
});

test('UTC slots map to 06, 14 and 22 Hong Kong time and manual polling is independent', async () => {
  assert.equal(snapshotCronUtc, '0 6,14,22 * * *');
  assert.equal(dispatchCronUtc, '* * * * *');
  for (const hour of ['06', '14', '22']) {
    assert.equal(scheduledSlot(() => Date.parse(`2026-12-19T${hour}:14:00Z`)), `2026-12-19T${hour}:00:00.000Z`);
  }
  assert.equal(scheduledSlot(() => Date.parse('2026-12-19T22:15:00Z')), null);
  const jobs = mockJobs({ value: null });
  assert.deepEqual(await createDispatcher({ jobs, provider: async () => assert.fail() })(), { scheduledCount: 0, outcome: 'idle' });
  assert.deepEqual(jobs.calls, [['claim']]);
});

test('Gemini fixture exposes only documented envelopes, pages, and mutation errors', async () => {
  const fixture = createCalendarFixture();
  const { teamId } = fixture;
  const page = await fixture.rpc('sdl_calendar_team', { p_team: teamId, p_limit: 1 });
  assert.equal(page.data.events[0].title, 'Minor Practice');
  assert.ok(page.data.nextCursor);
  fixture.replaceSnapshot();
  assert.equal((await fixture.rpc('sdl_calendar_team', { p_team: teamId, p_cursor: page.data.nextCursor })).status, 409);
  const request = { p_team: teamId, p_request_id: 'test-request' };
  const refreshed = await fixture.rpc('sdl_calendar_refresh', request);
  assert.deepEqual(await fixture.rpc('sdl_calendar_refresh', request), refreshed);
  const throttled = await fixture.rpc('sdl_calendar_refresh', { ...request, p_request_id: 'other-request' });
  assert.equal(throttled.status, 429);
  assert.ok(JSON.parse(throttled.error.details).retryAt);
  const guardian = createCalendarFixture({ access: 'guardian' });
  assert.equal((await guardian.rpc('sdl_calendar_refresh', request)).status, 403);
  assert.equal((await guardian.rpc('sdl_calendar_team', { p_team: teamId })).status, 200);
});
