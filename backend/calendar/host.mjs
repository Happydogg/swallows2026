import { createServer } from 'node:http';
import { createGoogleProvider, createImpersonatedTokenProvider, CalendarFailure } from './googleCalendar.mjs';
import { createDispatcher } from './runner.mjs';

const stagingUrl = 'https://wvurolqbjhuckkkjiiiv.supabase.co';
const metadataUrl = 'http://metadata.google.internal/computeMetadata/v1/instance/service-accounts/default/token';

async function workloadAccessToken(signal) {
  const response = await fetch(metadataUrl, {
    headers: { 'Metadata-Flavor': 'Google' },
    redirect: 'error',
    signal: AbortSignal.any([signal, AbortSignal.timeout(5000)]),
  });
  if (!response.ok || response.headers.get('Metadata-Flavor') !== 'Google') {
    throw new CalendarFailure('temporary', 'Attached runtime identity unavailable.');
  }
  return (await response.json()).access_token;
}

function createJobTransport(key) {
  async function rpc(name, args = {}) {
    const response = await fetch(`${stagingUrl}/rest/v1/rpc/sdl_calendar_job_${name}`, {
      method: 'POST',
      headers: { apikey: key, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      redirect: 'error',
      signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error(`Calendar job operation returned HTTP ${response.status}.`);
    return response.json();
  }
  return {
    schedule: slot => rpc('schedule', { p_slot: slot }),
    claim: () => rpc('claim'),
    finish: args => rpc('finish', args),
  };
}

const enabled = process.env.CALENDAR_DISPATCH_ENABLED === 'true';
const scheduled = process.env.CALENDAR_SCHEDULE_ENABLED === 'true';
const key = process.env.CALENDAR_SUPABASE_SECRET_KEY;
if (enabled && (!key?.startsWith('sb_secret_') || process.env.CALENDAR_STAGING_CONFIRMATION !== 'wvurolqbjhuckkkjiiiv')) {
  throw new Error('Approved staging project and secret key are required.');
}

const dispatch = createDispatcher({
  jobs: createJobTransport(key),
  provider: createGoogleProvider({
    getCalendarAccessToken: createImpersonatedTokenProvider({ getWorkloadAccessToken: workloadAccessToken }),
  }),
  scheduled,
});

// Cloud Run Invoker IAM is the HTTP authentication boundary. Never deploy with
// unauthenticated invocation or the invoker IAM check disabled.
createServer(async (request, response) => {
  if (request.method !== 'POST' || request.url !== '/dispatch') {
    response.writeHead(404).end();
    return;
  }
  if (!enabled) {
    response.writeHead(503).end();
    return;
  }
  try {
    const result = await dispatch();
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      .end(JSON.stringify(result));
  } catch {
    response.writeHead(503).end();
  }
}).listen(Number(process.env.PORT ?? 8080), '0.0.0.0');
