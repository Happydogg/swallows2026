import { CalendarFailure } from './googleCalendar.mjs';

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timestampPattern = /^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const kinds = new Set(['default', 'birthday', 'focusTime', 'fromGmail', 'outOfOffice', 'workingLocation']);

function isDate(value) {
  if (typeof value !== 'string' || !datePattern.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(date.valueOf()) && date.toISOString().slice(0, 10) === value;
}

function isTimestamp(value) {
  return typeof value === 'string' && timestampPattern.test(value)
    && isDate(value.slice(0, 10)) && Number.isFinite(Date.parse(value));
}

function cleanText(value, limit) {
  if (value == null) return null;
  if (typeof value !== 'string') throw new CalendarFailure('invalid', 'Invalid Calendar text.');
  const clean = value
    .replace(/(?:\b[\w+.-]+:\/\/|\bwww\.|\bmailto:)\S+/gi, '')
    .replace(/[^\s@]+@[^\s@]+/gu, '')
    .replace(/[\u0000-\u001f\u007f]+/gu, ' ')
    .trim();
  return Array.from(clean).slice(0, limit).join('') || null;
}

export function normalizeCalendarSnapshot(items, { timeMin, timeMax }) {
  if (!Array.isArray(items) || items.length > 5000 || !isTimestamp(timeMin) || !isTimestamp(timeMax)
      || Date.parse(timeMax) - Date.parse(timeMin) !== 180 * 86400000) {
    throw new CalendarFailure('invalid', 'Invalid Calendar snapshot window or size.');
  }
  const seen = new Set();
  const snapshot = [];
  for (const event of items) {
    if (typeof event?.id !== 'string' || !event.id || event.id.length > 1024 || seen.has(event.id)) {
      throw new CalendarFailure('invalid', 'Invalid or duplicate Calendar event identity.');
    }
    seen.add(event.id);
    if (event.status === 'cancelled') continue;
    if (event.status !== 'confirmed' && event.status !== 'tentative') {
      throw new CalendarFailure('invalid', 'Invalid Calendar event status.');
    }
    const allDay = isDate(event.start?.date) && isDate(event.end?.date)
      && event.start.dateTime == null && event.end.dateTime == null;
    const timed = isTimestamp(event.start?.dateTime) && isTimestamp(event.end?.dateTime)
      && event.start.date == null && event.end.date == null;
    const start = allDay ? `${event.start.date}T00:00:00+08:00` : event.start?.dateTime;
    const end = allDay ? `${event.end.date}T00:00:00+08:00` : event.end?.dateTime;
    if ((!allDay && !timed) || Date.parse(start) >= Date.parse(end)) {
      throw new CalendarFailure('invalid', 'Invalid Calendar event timing.');
    }
    if (Date.parse(start) >= Date.parse(timeMax) || Date.parse(end) <= Date.parse(timeMin)) continue;
    snapshot.push({
      id: event.id,
      title: cleanText(event.summary, 240) ?? 'Untitled event',
      location: cleanText(event.location, 300),
      kind: kinds.has(event.eventType) ? event.eventType : null,
      allDay,
      startsAt: allDay ? null : start,
      endsAt: allDay ? null : end,
      startDate: allDay ? event.start.date : null,
      endDateExclusive: allDay ? event.end.date : null,
    });
  }
  return snapshot;
}
