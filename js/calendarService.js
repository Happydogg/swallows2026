// CAL-04/05: Strict Calendar v1 RPC adapter, response validator, and timezone/all-day formatter.
// Uses only the authenticated Supabase RPC contract. Never calls Google APIs or stores credentials.
import { supabaseClient } from './config.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const VERSION_RE = /^\d+$/;

export const CALENDAR_STATES = Object.freeze([
  'not_configured',
  'syncing',
  'ready',
  'stale',
  'unavailable',
  'disconnected'
]);

const CALENDAR_STATE_SET = new Set(CALENDAR_STATES);

export const CALENDAR_STATE_META = Object.freeze({
  not_configured: Object.freeze({
    label: 'Not Set Up',
    tone: 'neutral',
    description: 'No team calendar is connected yet.'
  }),
  syncing: Object.freeze({
    label: 'Syncing',
    tone: 'info',
    description: 'Initial calendar synchronization is in progress.'
  }),
  ready: Object.freeze({
    label: 'Ready',
    tone: 'ok',
    description: 'Calendar snapshot is up to date.'
  }),
  stale: Object.freeze({
    label: 'Stale',
    tone: 'warn',
    description: 'Showing the last verified schedule while waiting for a fresh sync.'
  }),
  unavailable: Object.freeze({
    label: 'Unavailable',
    tone: 'error',
    description: 'Schedule is temporarily unavailable. Check the connected calendar or refresh.'
  }),
  disconnected: Object.freeze({
    label: 'Disconnected',
    tone: 'neutral',
    description: 'The team calendar connection was disconnected or revoked.'
  })
});

export function calendarStateMeta(state) {
  return CALENDAR_STATE_META[state] || CALENDAR_STATE_META.unavailable;
}

export function isValidUuid(value) {
  return typeof value === 'string' && UUID_RE.test(value);
}

export function isValidIsoTimestamp(value) {
  return typeof value === 'string' && value.length >= 10 && Number.isFinite(Date.parse(value));
}

export function isValidDateOnly(value) {
  if (typeof value !== 'string') return false;
  const match = DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return probe.getUTCFullYear() === year && probe.getUTCMonth() === month - 1 && probe.getUTCDate() === day;
}

export function generateCalendarRequestId() {
  if (typeof globalThis.crypto?.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof globalThis.crypto?.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 16; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map(b => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function parseRetryAt(details) {
  if (!details) return null;
  let parsed = details;
  if (typeof details === 'string') {
    try {
      parsed = JSON.parse(details);
    } catch {
      return null;
    }
  }
  const value = parsed?.retryAt;
  return isValidIsoTimestamp(value) ? value : null;
}

function invalidResponse(detail = 'Unexpected Calendar response.') {
  return Object.assign(new Error(detail), { status: 502, code: 'CALENDAR_INVALID_RESPONSE' });
}

function resolveHttpStatus(error, status) {
  if (Number.isInteger(status) && status >= 400) return status;
  if (Number.isInteger(error?.status) && error.status >= 400) return error.status;
  const code = String(error?.code || '').toUpperCase();
  if (code === 'PT401' || code === 'PGRST301' || code === '401') return 401;
  if (code === '42501' || code === 'PT403' || code === '403') return 403;
  if (code === 'PT409' || code === '409') return 409;
  if (code === 'PT429' || code === '429') return 429;
  if (code === 'PT400' || code === '400') return 400;
  if (code === 'PGRST202' || code === '404') return 404;
  return 503;
}

export function normalizeCalendarError(error, status) {
  const httpStatus = resolveHttpStatus(error, status);
  const code = String(error?.code || '');
  const retryAt = httpStatus === 429 ? parseRetryAt(error?.details) : null;
  let message = 'Calendar service is currently unavailable. Please try again.';
  if (httpStatus === 401) message = 'Your session expired. Sign in again to view team schedules.';
  else if (httpStatus === 403) message = 'Calendar access is unavailable for this team. Refresh your account permissions.';
  else if (httpStatus === 409) message = 'Calendar state changed. Reloading the latest data.';
  else if (httpStatus === 429) message = 'Calendar refresh cooldown is active. Try again after the cooldown ends.';
  else if (httpStatus === 400) message = 'Calendar request was not accepted. Refresh and try again.';
  else if (httpStatus === 404) message = 'Team Calendar is not available in this environment yet.';
  return Object.assign(new Error(message), {
    status: httpStatus,
    code,
    retryAt,
    serverMessage: typeof error?.message === 'string' ? error.message : ''
  });
}

function validateTeamSummary(row) {
  if (!row || typeof row !== 'object' || !isValidUuid(row.teamId) || !CALENDAR_STATE_SET.has(row.state)) {
    throw invalidResponse('Invalid Calendar team summary.');
  }
  if (row.lastSuccessfulAt !== null && !isValidIsoTimestamp(row.lastSuccessfulAt)) {
    throw invalidResponse('Invalid Calendar lastSuccessfulAt timestamp.');
  }
  if (row.coverageEnd !== null && !isValidIsoTimestamp(row.coverageEnd)) {
    throw invalidResponse('Invalid Calendar coverageEnd timestamp.');
  }
  if (typeof row.refreshInProgress !== 'boolean') {
    throw invalidResponse('Invalid Calendar refreshInProgress flag.');
  }
  return {
    teamId: row.teamId,
    teamName: typeof row.teamName === 'string' ? row.teamName : 'Team',
    state: row.state,
    lastSuccessfulAt: row.lastSuccessfulAt,
    coverageEnd: row.coverageEnd,
    refreshInProgress: row.refreshInProgress
  };
}

function validateEventRow(row) {
  if (!row || typeof row !== 'object' || !isValidUuid(row.id) || !isValidUuid(row.teamId) || typeof row.allDay !== 'boolean') {
    throw invalidResponse('Invalid Calendar event record.');
  }
  if (row.allDay) {
    if (!isValidDateOnly(row.startDate) || !isValidDateOnly(row.endDateExclusive)) {
      throw invalidResponse('Invalid all-day Calendar event dates.');
    }
  } else {
    if (!isValidIsoTimestamp(row.startsAt) || !isValidIsoTimestamp(row.endsAt)) {
      throw invalidResponse('Invalid timed Calendar event timestamps.');
    }
  }
  return {
    id: row.id,
    teamId: row.teamId,
    title: typeof row.title === 'string' && row.title.trim() ? row.title.trim() : 'Team event',
    location: typeof row.location === 'string' && row.location.trim() ? row.location.trim() : null,
    kind: typeof row.kind === 'string' ? row.kind : 'default',
    allDay: row.allDay,
    sourceTimeZone: typeof row.sourceTimeZone === 'string' && row.sourceTimeZone.trim() ? row.sourceTimeZone.trim() : 'UTC',
    startsAt: row.allDay ? null : row.startsAt,
    endsAt: row.allDay ? null : row.endsAt,
    startDate: row.allDay ? row.startDate : null,
    endDateExclusive: row.allDay ? row.endDateExclusive : null
  };
}

export function validateCalendarResponse(data, { requireSettings = false } = {}) {
  if (!data || typeof data !== 'object' || data.schemaVersion !== 1 || !isValidIsoTimestamp(data.serverTime)) {
    throw invalidResponse('Unsupported Calendar response schema.');
  }
  if (!Array.isArray(data.teams) || !Array.isArray(data.events)) {
    throw invalidResponse('Malformed Calendar collections.');
  }
  if (data.nextCursor !== null && (typeof data.nextCursor !== 'string' || !data.nextCursor.length)) {
    throw invalidResponse('Invalid Calendar pagination cursor.');
  }

  const base = {
    schemaVersion: 1,
    serverTime: data.serverTime,
    teams: data.teams.map(validateTeamSummary),
    events: data.events.map(validateEventRow),
    nextCursor: data.nextCursor
  };

  if (!requireSettings) return base;

  if (typeof data.version !== 'string' || !VERSION_RE.test(data.version)) {
    throw invalidResponse('Invalid Calendar settings version.');
  }
  if (data.bindingId !== null && !isValidUuid(data.bindingId)) {
    throw invalidResponse('Invalid Calendar bindingId.');
  }
  if (!Array.isArray(data.bindingChoices)) {
    throw invalidResponse('Invalid Calendar bindingChoices.');
  }
  const bindingChoices = data.bindingChoices.map(choice => {
    if (!choice || typeof choice !== 'object' || !isValidUuid(choice.id)) {
      throw invalidResponse('Invalid Calendar binding choice.');
    }
    return {
      id: choice.id,
      label: typeof choice.label === 'string' && choice.label.trim() ? choice.label.trim() : 'Approved calendar'
    };
  });
  if (data.lastAttemptAt !== null && !isValidIsoTimestamp(data.lastAttemptAt)) {
    throw invalidResponse('Invalid Calendar lastAttemptAt.');
  }
  if (data.lastSuccessfulAt !== null && !isValidIsoTimestamp(data.lastSuccessfulAt)) {
    throw invalidResponse('Invalid Calendar lastSuccessfulAt.');
  }
  if (!Number.isInteger(data.cooldownSeconds) || data.cooldownSeconds < 0) {
    throw invalidResponse('Invalid Calendar cooldownSeconds.');
  }
  if (data.retryAt !== null && !isValidIsoTimestamp(data.retryAt)) {
    throw invalidResponse('Invalid Calendar retryAt.');
  }

  return {
    ...base,
    version: data.version,
    bindingId: data.bindingId,
    bindingChoices,
    lastAttemptAt: data.lastAttemptAt,
    lastSuccessfulAt: data.lastSuccessfulAt,
    cooldownSeconds: data.cooldownSeconds,
    retryAt: data.retryAt
  };
}

export function safeTimeZone(timeZone) {
  const candidate = typeof timeZone === 'string' && timeZone.trim() ? timeZone.trim() : 'UTC';
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: candidate });
    return candidate;
  } catch {
    return 'UTC';
  }
}

export function dateKeyInTimeZone(isoString, timeZone = 'UTC') {
  if (!isValidIsoTimestamp(isoString)) return '';
  const tz = safeTimeZone(timeZone);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(new Date(isoString));
  const map = Object.fromEntries(parts.map(part => [part.type, part.value]));
  return `${map.year}-${map.month}-${map.day}`;
}

export function addCalendarDays(ymd, deltaDays) {
  const match = DATE_RE.exec(String(ymd || ''));
  if (!match) return '';
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatCalendarDateParts(ymd) {
  const match = DATE_RE.exec(String(ymd || ''));
  if (!match) return { dayShort: '', monthShort: '', dayNumber: '', fullLabel: '', shortLabel: '' };
  const utcDate = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  const dayShort = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', weekday: 'short' }).format(utcDate);
  const monthShort = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', month: 'short' }).format(utcDate);
  const dayNumber = String(Number(match[3]));
  const fullLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    weekday: 'short',
    month: 'short',
    day: 'numeric',
    year: 'numeric'
  }).format(utcDate);
  const shortLabel = new Intl.DateTimeFormat('en-US', {
    timeZone: 'UTC',
    month: 'short',
    day: 'numeric'
  }).format(utcDate);
  return { dayShort, monthShort, dayNumber, fullLabel, shortLabel };
}

function shortTimeZoneName(isoString, tz) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      timeZoneName: 'short',
      hour: 'numeric'
    }).formatToParts(new Date(isoString));
    return parts.find(p => p.type === 'timeZoneName')?.value || tz;
  } catch {
    return tz;
  }
}

export function formatEventSchedule(event, { serverTime = null } = {}) {
  const tz = safeTimeZone(event?.sourceTimeZone);
  const refNowIso = isValidIsoTimestamp(serverTime) ? serverTime : new Date().toISOString();

  if (event?.allDay) {
    const startDate = event.startDate;
    const inclusiveEnd = addCalendarDays(event.endDateExclusive, -1) || startDate;
    const clampedEnd = inclusiveEnd < startDate ? startDate : inclusiveEnd;
    const isMultiDay = clampedEnd > startDate;
    const startParts = formatCalendarDateParts(startDate);
    const endParts = formatCalendarDateParts(clampedEnd);
    const todayKey = dateKeyInTimeZone(refNowIso, tz);
    const isOngoing = Boolean(todayKey && todayKey >= startDate && todayKey < event.endDateExclusive);
    return {
      dateKey: startDate,
      dateLabel: startParts.fullLabel,
      dayShort: startParts.dayShort,
      monthShort: startParts.monthShort,
      dayNumber: startParts.dayNumber,
      timeLabel: isMultiDay ? `All day · ${startParts.shortLabel} – ${endParts.shortLabel}` : 'All day',
      timeZoneLabel: '',
      isAllDay: true,
      isMultiDay,
      isOngoing
    };
  }

  const startKey = dateKeyInTimeZone(event.startsAt, tz);
  const endKey = dateKeyInTimeZone(event.endsAt, tz);
  const startParts = formatCalendarDateParts(startKey);
  const endParts = formatCalendarDateParts(endKey);
  const timeFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: tz,
    hour: 'numeric',
    minute: '2-digit'
  });
  const startTime = timeFmt.format(new Date(event.startsAt));
  const endTime = timeFmt.format(new Date(event.endsAt));
  const isMultiDay = Boolean(startKey && endKey && endKey !== startKey);
  const tzShort = shortTimeZoneName(event.startsAt, tz);
  const refMs = Date.parse(refNowIso);
  const startMs = Date.parse(event.startsAt);
  const endMs = Date.parse(event.endsAt);
  const isOngoing = Number.isFinite(refMs) && Number.isFinite(startMs) && Number.isFinite(endMs) && startMs <= refMs && refMs < endMs;

  return {
    dateKey: startKey,
    dateLabel: startParts.fullLabel,
    dayShort: startParts.dayShort,
    monthShort: startParts.monthShort,
    dayNumber: startParts.dayNumber,
    timeLabel: isMultiDay
      ? `${startParts.shortLabel}, ${startTime} – ${endParts.shortLabel}, ${endTime}`
      : `${startTime} – ${endTime}`,
    timeZoneLabel: tzShort,
    isAllDay: false,
    isMultiDay,
    isOngoing
  };
}

export function groupEventsByDate(events = [], { teamsById = {}, serverTime = null } = {}) {
  const refIso = isValidIsoTimestamp(serverTime) ? serverTime : new Date().toISOString();
  const groups = [];
  const byKey = new Map();

  for (const event of events) {
    const formatted = formatEventSchedule(event, { serverTime: refIso });
    const tz = safeTimeZone(event.sourceTimeZone);
    const todayKey = dateKeyInTimeZone(refIso, tz);
    const tomorrowKey = todayKey ? addCalendarDays(todayKey, 1) : '';
    const dateKey = formatted.dateKey || 'unknown';
    let group = byKey.get(dateKey);
    if (!group) {
      let relativeLabel = '';
      if (dateKey === todayKey) relativeLabel = 'Today';
      else if (dateKey === tomorrowKey) relativeLabel = 'Tomorrow';
      const heading = relativeLabel ? `${relativeLabel} · ${formatted.dateLabel}` : formatted.dateLabel;
      group = { dateKey, relativeLabel, heading, items: [] };
      byKey.set(dateKey, group);
      groups.push(group);
    }
    const team = teamsById[event.teamId];
    group.items.push({
      ...event,
      teamName: team?.teamName || team?.name || 'Team',
      schedule: formatted
    });
  }
  return groups;
}

export function formatTimestamp(isoString, { timeZone = null } = {}) {
  if (!isValidIsoTimestamp(isoString)) return '';
  const options = {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit'
  };
  if (timeZone) {
    options.timeZone = safeTimeZone(timeZone);
    options.timeZoneName = 'short';
  }
  return new Intl.DateTimeFormat('en-US', options).format(new Date(isoString));
}

export function formatCoverageDate(isoString, { timeZone = null } = {}) {
  if (!isValidIsoTimestamp(isoString)) return '';
  const options = { month: 'short', day: 'numeric', year: 'numeric' };
  if (timeZone) options.timeZone = safeTimeZone(timeZone);
  return new Intl.DateTimeFormat('en-US', options).format(new Date(isoString));
}

async function callCalendarRpc(client, name, args, signal) {
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (!client || typeof client.rpc !== 'function') {
    throw normalizeCalendarError({ code: 'PGRST202', message: 'Calendar RPC unavailable' }, 404);
  }
  let request = client.rpc(name, args);
  if (signal && typeof request?.abortSignal === 'function') {
    request = request.abortSignal(signal);
  }
  const response = await request;
  if (signal?.aborted) throw new DOMException('Cancelled', 'AbortError');
  if (response?.error) {
    throw normalizeCalendarError(response.error, response.status);
  }
  return response?.data;
}

export function createCalendarService({ client = supabaseClient } = {}) {
  return {
    async fetchHome({ teamIds = null, signal } = {}) {
      let args = {};
      if (teamIds !== null) {
        if (!Array.isArray(teamIds)) {
          throw Object.assign(new Error('Team list must be an array.'), { status: 400, code: 'PT400' });
        }
        const unique = [...new Set(teamIds.filter(isValidUuid))].slice(0, 50);
        args = { p_team_ids: unique };
      }
      const data = await callCalendarRpc(client, 'sdl_calendar_home', args, signal);
      const validated = validateCalendarResponse(data, { requireSettings: false });
      return {
        ...validated,
        events: validated.events.slice(0, 3)
      };
    },

    async fetchTeam({ teamId, cursor = null, limit = 25, signal } = {}) {
      if (!isValidUuid(teamId)) {
        throw Object.assign(new Error('Valid team ID required.'), { status: 400, code: 'PT400' });
      }
      const safeLimit = Number.isInteger(limit) && limit >= 1 && limit <= 50 ? limit : 25;
      const args = {
        p_team: teamId,
        p_cursor: cursor === null || cursor === undefined ? null : String(cursor),
        p_limit: safeLimit
      };
      const data = await callCalendarRpc(client, 'sdl_calendar_team', args, signal);
      return validateCalendarResponse(data, { requireSettings: false });
    },

    async fetchSettings({ teamId, signal } = {}) {
      if (!isValidUuid(teamId)) {
        throw Object.assign(new Error('Valid team ID required.'), { status: 400, code: 'PT400' });
      }
      const data = await callCalendarRpc(client, 'sdl_calendar_settings', { p_team: teamId }, signal);
      return validateCalendarResponse(data, { requireSettings: true });
    },

    async configure({ teamId, bindingId, expectedVersion, requestId, signal } = {}) {
      if (!isValidUuid(teamId)) {
        throw Object.assign(new Error('Valid team ID required.'), { status: 400, code: 'PT400' });
      }
      if (bindingId !== null && !isValidUuid(bindingId)) {
        throw Object.assign(new Error('Valid approved calendar choice required.'), { status: 400, code: 'PT400' });
      }
      if (typeof expectedVersion !== 'string' || !VERSION_RE.test(expectedVersion)) {
        throw Object.assign(new Error('Calendar settings version required.'), { status: 400, code: 'PT400' });
      }
      if (!isValidUuid(requestId)) {
        throw Object.assign(new Error('Calendar request ID required.'), { status: 400, code: 'PT400' });
      }
      const data = await callCalendarRpc(client, 'sdl_calendar_configure', {
        p_team: teamId,
        p_binding: bindingId,
        p_expected_version: expectedVersion,
        p_request_id: requestId
      }, signal);
      return validateCalendarResponse(data, { requireSettings: true });
    },

    async refresh({ teamId, requestId, signal } = {}) {
      if (!isValidUuid(teamId)) {
        throw Object.assign(new Error('Valid team ID required.'), { status: 400, code: 'PT400' });
      }
      if (!isValidUuid(requestId)) {
        throw Object.assign(new Error('Calendar request ID required.'), { status: 400, code: 'PT400' });
      }
      const data = await callCalendarRpc(client, 'sdl_calendar_refresh', {
        p_team: teamId,
        p_request_id: requestId
      }, signal);
      return validateCalendarResponse(data, { requireSettings: true });
    }
  };
}
