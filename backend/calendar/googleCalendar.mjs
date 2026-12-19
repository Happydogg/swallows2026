export const calendarScope = 'https://www.googleapis.com/auth/calendar.events.readonly';
const serviceAccount = 'sdl-calendar-reader@swallows-datalab.iam.gserviceaccount.com';
const tokenUrl = `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${serviceAccount}:generateAccessToken`;
const eventsUrl = 'https://www.googleapis.com/calendar/v3/calendars/';
const maxPages = 10;
const pageSize = 500;

export class CalendarFailure extends Error {
  constructor(kind, message) {
    super(message);
    this.kind = kind;
  }
}

async function googleJson(fetcher, url, options, signal, fromCalendar = false) {
  let response;
  try {
    response = await fetcher(url, {
      ...options, redirect: 'error',
      signal: AbortSignal.any([signal, AbortSignal.timeout(12000)]),
    });
    if (fromCalendar && [404, 410].includes(response.status)) {
      throw new CalendarFailure('source_lost', 'Calendar source is no longer accessible.');
    }
    if (!response.ok) throw new CalendarFailure('temporary', `Google returned HTTP ${response.status}.`);
    return await response.json();
  } catch (error) {
    if (error instanceof CalendarFailure) throw error;
    if (error instanceof SyntaxError) throw new CalendarFailure('invalid', 'Google returned invalid JSON.');
    throw new CalendarFailure('temporary', 'Google request failed.');
  }
}

export function createImpersonatedTokenProvider({ getWorkloadAccessToken, fetcher = fetch }) {
  return async signal => {
    const workloadToken = await getWorkloadAccessToken(signal);
    if (typeof workloadToken !== 'string' || !/^[\x21-\x7e]+$/.test(workloadToken)) {
      throw new CalendarFailure('temporary', 'Runtime IAM bearer unavailable.');
    }
    const token = await googleJson(fetcher, tokenUrl, {
      method: 'POST',
      headers: { Authorization: `Bearer ${workloadToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: [calendarScope], lifetime: '600s' }),
    }, signal);
    if (typeof token?.accessToken !== 'string' || !/^[\x21-\x7e]+$/.test(token.accessToken)) {
      throw new CalendarFailure('temporary', 'Google did not return a valid Calendar bearer.');
    }
    return token.accessToken;
  };
}

export function createGoogleProvider({ getCalendarAccessToken, fetcher = fetch }) {
  return async ({ calendarId, timeMin, timeMax }, signal = AbortSignal.timeout(90000)) => {
    const bearer = await getCalendarAccessToken(signal);
    const params = new URLSearchParams({
      timeMin, timeMax, singleEvents: 'true', showDeleted: 'false', timeZone: 'Asia/Hong_Kong',
      maxResults: String(pageSize),
      fields: 'accessRole,nextPageToken,items(id,summary,location,eventType,status,start(date,dateTime),end(date,dateTime))',
    });
    const items = [];
    const seenTokens = new Set();
    const url = `${eventsUrl}${encodeURIComponent(calendarId)}/events`;
    for (let page = 0; page < maxPages; page += 1) {
      const result = await googleJson(fetcher, `${url}?${params}`, {
        headers: { Authorization: `Bearer ${bearer}` },
      }, signal, true);
      if (['none', 'freeBusyReader', 'writer', 'writerWithoutPrivateAccess', 'owner'].includes(result?.accessRole)) {
        throw new CalendarFailure('source_lost', 'Google did not report reader access.');
      }
      if (result?.accessRole !== 'reader' || (result.items !== undefined && !Array.isArray(result.items))) {
        throw new CalendarFailure('invalid', 'Google returned an invalid Calendar page.');
      }
      if ((result.items?.length ?? 0) > pageSize) {
        throw new CalendarFailure('invalid', 'Calendar page exceeded its bound.');
      }
      items.push(...(result.items ?? []));
      if (result.nextPageToken === undefined) return items;
      const next = result.nextPageToken;
      if (typeof next !== 'string' || next.length === 0 || next.length > 8192 || seenTokens.has(next)) {
        throw new CalendarFailure('invalid', 'Google returned an invalid Calendar page token.');
      }
      seenTokens.add(next);
      params.set('pageToken', next);
    }
    throw new CalendarFailure('invalid', 'Calendar snapshot exceeded its page limit.');
  };
}
