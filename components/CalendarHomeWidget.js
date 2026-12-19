// CAL-04: Upcoming Schedule widget for Family Home & Coach Home (max 3 events).
// Displays only server-scoped events for the active workspace; plain text only.
import { TeamCrest } from './TeamCrest.js';
import {
  calendarStateMeta,
  formatEventSchedule,
  formatTimestamp
} from '../js/calendarService.js';

const BADGE_CLASSES = Object.freeze({
  ok: 'border-[#8ad66b]/35 bg-[#418b31]/20 text-[#8ad66b]',
  info: 'border-cyan-400/35 bg-cyan-950/40 text-cyan-200',
  warn: 'border-amber-400/40 bg-amber-950/35 text-amber-200',
  error: 'border-rose-400/40 bg-rose-950/35 text-rose-200',
  neutral: 'border-white/15 bg-white/5 text-slate-300'
});

export const CalendarHomeWidget = {
  name: 'CalendarHomeWidget',
  components: { TeamCrest },
  props: {
    controller: { type: Object, required: true },
    title: { type: String, default: 'Practice & Game Calendar' },
    subtitle: { type: String, default: '' },
    variant: { type: String, default: 'family' }, // 'family' | 'coach'
    filterTeamIds: { type: Array, default: null }
  },
  emits: ['open-schedule', 'refresh-permissions'],
  setup(props) {
    const allowedSet = Vue.computed(() => {
      if (!Array.isArray(props.filterTeamIds) || !props.filterTeamIds.length) return null;
      return new Set(props.filterTeamIds);
    });

    const visibleTeams = Vue.computed(() => {
      const list = props.controller.homeTeams.value || [];
      if (!allowedSet.value) return list;
      return list.filter(t => allowedSet.value.has(t.teamId));
    });

    const teamsById = Vue.computed(() =>
      Object.fromEntries(visibleTeams.value.map(t => [t.teamId, t]))
    );

    const visibleEvents = Vue.computed(() => {
      const list = props.controller.homeEvents.value || [];
      const filtered = allowedSet.value ? list.filter(e => allowedSet.value.has(e.teamId)) : list;
      const serverTime = props.controller.homeServerTime.value;
      return filtered.slice(0, 3).map(event => ({
        ...event,
        teamName: teamsById.value[event.teamId]?.teamName || 'Team',
        schedule: formatEventSchedule(event, { serverTime })
      }));
    });

    const aggregateState = Vue.computed(() => {
      const teams = visibleTeams.value;
      if (!teams.length) return 'not_configured';
      const states = new Set(teams.map(t => t.state));
      if (states.has('ready')) return 'ready';
      if (states.has('stale')) return 'stale';
      if (states.has('syncing')) return 'syncing';
      if (states.has('unavailable')) return 'unavailable';
      if (states.has('disconnected')) return 'disconnected';
      return 'not_configured';
    });

    const hasStaleTeam = Vue.computed(() =>
      visibleTeams.value.some(t => t.state === 'stale')
    );

    const anyRefreshing = Vue.computed(() =>
      visibleTeams.value.some(t => t.refreshInProgress)
    );

    const stateMeta = Vue.computed(() => calendarStateMeta(aggregateState.value));
    const badgeClass = Vue.computed(() => BADGE_CLASSES[stateMeta.value.tone] || BADGE_CLASSES.neutral);

    const lastSyncedLabel = Vue.computed(() => {
      const timestamps = visibleTeams.value
        .map(t => t.lastSuccessfulAt)
        .filter(Boolean)
        .sort();
      const latest = timestamps.at(-1);
      return latest ? formatTimestamp(latest) : '';
    });

    const emptyCopy = Vue.computed(() => {
      const s = aggregateState.value;
      if (s === 'not_configured') {
        return {
          heading: 'Schedule not yet connected',
          body: props.variant === 'coach'
            ? 'Connect an approved team calendar in Team Settings to display upcoming practices and games.'
            : 'Your team calendar has not been connected yet. Upcoming practices and games will appear here once set up by your club.'
        };
      }
      if (s === 'syncing') {
        return {
          heading: 'Syncing team calendar…',
          body: 'The first calendar sync is running now. Upcoming events will appear shortly.'
        };
      }
      if (s === 'disconnected') {
        return {
          heading: 'Calendar disconnected',
          body: 'The connected team calendar was disconnected. Reconnect an approved calendar in Team Settings to resume updates.'
        };
      }
      if (s === 'unavailable') {
        return {
          heading: 'Schedule temporarily unavailable',
          body: 'A current schedule snapshot is not available right now. Try refreshing or check Team Settings.'
        };
      }
      return {
        heading: 'No upcoming events scheduled',
        body: 'There are no upcoming practices or games in the current schedule window.'
      };
    });

    return {
      visibleTeams,
      visibleEvents,
      aggregateState,
      hasStaleTeam,
      anyRefreshing,
      stateMeta,
      badgeClass,
      lastSyncedLabel,
      emptyCopy
    };
  },
  template: `
    <section class="sd-glass-card sdl-panel rounded-2xl p-4 sm:p-5 backdrop-blur-xl space-y-3.5" aria-label="Upcoming schedule">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div class="min-w-0">
          <div class="flex flex-wrap items-center gap-2">
            <h2 class="text-sm sm:text-base font-bold text-white">{{ title }}</h2>
            <span v-if="controller.homeLoaded.value && !controller.homeError.value"
              :class="badgeClass"
              class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
              {{ anyRefreshing ? 'Syncing' : stateMeta.label }}
            </span>
          </div>
          <p v-if="subtitle" class="mt-0.5 text-[11px] text-slate-400">{{ subtitle }}</p>
          <p v-else-if="lastSyncedLabel" class="mt-0.5 text-[11px] text-slate-400">
            Last synced {{ lastSyncedLabel }}
          </p>
        </div>
        <button type="button" @click="$emit('open-schedule')"
          class="shrink-0 text-xs font-semibold text-[#8ad66b] hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ad66b]">
          Full schedule ›
        </button>
      </div>

      <!-- Loading State -->
      <p v-if="controller.homeLoading.value && !visibleEvents.length" role="status"
        class="sd-glass-inset sdl-inset rounded-xl p-3.5 text-xs text-slate-300">
        Loading upcoming team schedule…
      </p>

      <!-- Auth / Access / Error State -->
      <div v-else-if="controller.homeError.value" role="alert"
        class="space-y-2.5 rounded-xl border border-rose-600/45 bg-rose-950/25 p-3.5 text-xs text-rose-200">
        <p>{{ controller.homeError.value }}</p>
        <div class="flex flex-wrap gap-2">
          <button v-if="controller.homeDenied.value" type="button" @click="$emit('refresh-permissions')"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh permissions</button>
          <button v-else-if="!controller.homeAuthRequired.value" type="button" @click="controller.loadHome()"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Retry</button>
        </div>
      </div>

      <!-- Stale Snapshot Warning (still displays last verified events below) -->
      <p v-if="hasStaleTeam && visibleEvents.length" role="status"
        class="rounded-xl border border-amber-500/40 bg-amber-950/25 px-3 py-2 text-xs text-amber-200">
        Showing the last verified schedule while waiting for a fresh sync.
      </p>

      <!-- Event List (Max 3 Upcoming Events) -->
      <div v-if="!controller.homeError.value && visibleEvents.length" class="space-y-2.5">
        <article v-for="item in visibleEvents" :key="item.id"
          class="sd-glass-inset sdl-inset flex items-start gap-3 rounded-xl p-3">
          <div aria-hidden="true"
            class="flex w-12 shrink-0 flex-col items-center justify-center rounded-xl border border-white/10 bg-[#103857] py-1.5 text-center">
            <span class="text-[10px] font-bold uppercase tracking-wider text-[#8ad66b]">{{ item.schedule.monthShort }}</span>
            <span class="text-base font-black leading-tight text-white">{{ item.schedule.dayNumber }}</span>
            <span class="text-[10px] font-semibold text-slate-300">{{ item.schedule.dayShort }}</span>
          </div>

          <div class="min-w-0 flex-1 space-y-1">
            <div class="flex flex-wrap items-center gap-1.5">
              <h3 class="truncate text-sm font-bold text-white">{{ item.title }}</h3>
              <span v-if="item.schedule.isOngoing"
                class="rounded-full border border-[#8ad66b]/40 bg-[#418b31]/25 px-2 py-0.5 text-[10px] font-bold text-[#8ad66b]">
                In progress
              </span>
            </div>

            <p class="flex flex-wrap items-center gap-1.5 text-xs text-slate-200">
              <span v-if="item.schedule.isAllDay"
                class="rounded-md border border-[#8ad66b]/30 bg-[#418b31]/18 px-1.5 py-0.5 text-[11px] font-semibold text-[#8ad66b]">
                {{ item.schedule.timeLabel }}
              </span>
              <span v-else class="font-medium">
                {{ item.schedule.timeLabel }}<span v-if="item.schedule.timeZoneLabel" class="ml-1 text-[11px] text-slate-400">{{ item.schedule.timeZoneLabel }}</span>
              </span>
            </p>

            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span class="inline-flex min-w-0 items-center gap-1.5 font-semibold text-slate-300">
                <team-crest :name="item.teamName" size="xs"></team-crest>
                <span class="truncate">{{ item.teamName }}</span>
              </span>
              <span v-if="item.location" class="inline-flex min-w-0 items-center gap-1 truncate">
                <svg class="h-3.5 w-3.5 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                <span class="truncate">{{ item.location }}</span>
              </span>
            </div>
          </div>
        </article>
      </div>

      <!-- Honest Empty / Syncing / Not Set Up State -->
      <div v-else-if="!controller.homeLoading.value && !controller.homeError.value"
        class="sd-glass-inset sdl-inset flex items-start gap-3.5 rounded-xl p-3.5">
        <span aria-hidden="true"
          class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-[#103857] text-[#8ad66b]">
          <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
        </span>
        <div class="min-w-0">
          <p class="text-sm font-semibold text-white">{{ emptyCopy.heading }}</p>
          <p class="mt-0.5 text-xs leading-relaxed text-slate-400">{{ emptyCopy.body }}</p>
        </div>
      </div>
    </section>
  `
};
