import { CalendarFailure } from './googleCalendar.mjs';
import { normalizeCalendarSnapshot } from './normalize.mjs';

export const snapshotCronUtc = '0 6,14,22 * * *';
export const dispatchCronUtc = '* * * * *';
export function scheduledSlot(clock) {
  const utc = new Date(clock());
  if (![6, 14, 22].includes(utc.getUTCHours()) || utc.getUTCMinutes() >= 15) return null;
  utc.setUTCMinutes(0, 0, 0);
  return utc.toISOString();
}

export function createDispatcher({ jobs, provider, clock = Date.now, scheduled = false }) {
  return async () => {
    const slot = scheduled ? scheduledSlot(clock) : null;
    const scheduledCount = slot === null ? 0 : await jobs.schedule(slot);
    const job = await jobs.claim();
    if (!job) return { scheduledCount, outcome: 'idle' };
    const lease = { p_team: job.teamId, p_version: job.version, p_lease: job.lease };
    let events;
    try {
      events = normalizeCalendarSnapshot(await provider(job), job);
    } catch (error) {
      const failure = error instanceof CalendarFailure ? error.kind : 'temporary';
      const recorded = await jobs.finish({ ...lease, p_failure: failure });
      return { scheduledCount, outcome: recorded ? failure : 'superseded' };
    }
    // If publication fails, the lease expires and a later dispatcher retries.
    const published = await jobs.finish({ ...lease, p_events: events });
    return { scheduledCount, outcome: published ? 'published' : 'superseded' };
  };
}
