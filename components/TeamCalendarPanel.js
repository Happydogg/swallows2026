// CAL-04: Full chronological Team Hub upcoming schedule with date grouping,
// timed/all-day rendering, coverage horizon, stale/empty states, and cursor pagination.
import { TeamCrest } from './TeamCrest.js';
import {
  calendarStateMeta,
  groupEventsByDate,
  formatTimestamp,
  formatCoverageDate
} from '../js/calendarService.js';

const BADGE_CLASSES = Object.freeze({
  ok: 'border-[#8ad66b]/35 bg-[#418b31]/20 text-[#8ad66b]',
  info: 'border-cyan-400/35 bg-cyan-950/40 text-cyan-200',
  warn: 'border-amber-400/40 bg-amber-950/35 text-amber-200',
  error: 'border-rose-400/40 bg-rose-950/35 text-rose-200',
  neutral: 'border-white/15 bg-white/5 text-slate-300'
});

export const TeamCalendarPanel = {
  name: 'TeamCalendarPanel',
  components: { TeamCrest },
  props: {
    controller: { type: Object, required: true },
    teams: { type: Array, default: () => [] },
    selectedTeamId: { type: String, default: '' },
    canManage: { type: Boolean, default: false }
  },
  emits: ['select-team', 'open-settings', 'refresh-permissions'],
  setup(props, { emit }) {
    const activeTeamId = Vue.computed(() => {
      if (props.selectedTeamId && props.teams.some(t => t.id === props.selectedTeamId)) {
        return props.selectedTeamId;
      }
      if (props.controller.teamSelectedId.value && props.teams.some(t => t.id === props.controller.teamSelectedId.value)) {
        return props.controller.teamSelectedId.value;
      }
      return props.teams[0]?.id || '';
    });

    const activeTeam = Vue.computed(() =>
      props.teams.find(t => t.id === activeTeamId.value) || null
    );

    const teamsById = Vue.computed(() => {
      const map = {};
      for (const team of props.teams) map[team.id] = { teamId: team.id, teamName: team.name };
      const meta = props.controller.teamMeta.value;
      if (meta?.teamId) map[meta.teamId] = meta;
      return map;
    });

    const groupedDays = Vue.computed(() =>
      groupEventsByDate(props.controller.teamEvents.value || [], {
        teamsById: teamsById.value,
        serverTime: props.controller.teamServerTime.value
      })
    );

    const stateMeta = Vue.computed(() =>
      calendarStateMeta(props.controller.teamMeta.value?.state || 'not_configured')
    );

    const badgeClass = Vue.computed(() =>
      BADGE_CLASSES[stateMeta.value.tone] || BADGE_CLASSES.neutral
    );

    const primaryTimeZone = Vue.computed(() =>
      props.controller.teamEvents.value?.[0]?.sourceTimeZone || null
    );

    const lastSyncedText = Vue.computed(() =>
      formatTimestamp(props.controller.teamMeta.value?.lastSuccessfulAt, { timeZone: primaryTimeZone.value })
    );

    const coverageText = Vue.computed(() =>
      formatCoverageDate(props.controller.teamMeta.value?.coverageEnd, { timeZone: primaryTimeZone.value })
    );

    function chooseTeam(teamId) {
      if (!teamId) return;
      emit('select-team', teamId);
      void props.controller.loadTeam(teamId, { append: false });
    }

    function reloadCurrent() {
      if (activeTeamId.value) {
        void props.controller.loadTeam(activeTeamId.value, { append: false });
      }
    }

    Vue.watch(
      () => [activeTeamId.value, props.controller.enabled.value],
      ([teamId, on]) => {
        if (!on) return;
        if (!teamId) {
          props.controller.clearTeam();
          return;
        }
        if (props.controller.teamSelectedId.value !== teamId || !props.controller.teamLoaded.value) {
          void props.controller.loadTeam(teamId, { append: false });
        }
      },
      { immediate: true }
    );

    return {
      activeTeamId,
      activeTeam,
      groupedDays,
      stateMeta,
      badgeClass,
      lastSyncedText,
      coverageText,
      chooseTeam,
      reloadCurrent
    };
  },
  template: `
    <section class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="Team schedule">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="flex min-w-0 items-center gap-3">
          <team-crest v-if="activeTeam" :name="activeTeam.name" size="sm"></team-crest>
          <div class="min-w-0">
            <div class="flex flex-wrap items-center gap-2">
              <h2 class="text-lg sm:text-xl font-black tracking-tight text-white">
                {{ activeTeam ? activeTeam.name + ' Schedule' : 'Team Schedule' }}
              </h2>
              <span v-if="controller.teamLoaded.value && controller.teamMeta.value"
                :class="badgeClass"
                class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                {{ controller.teamMeta.value.refreshInProgress ? 'Syncing' : stateMeta.label }}
              </span>
            </div>
            <p class="mt-0.5 text-xs sdl-muted">
              <template v-if="lastSyncedText">Last synced {{ lastSyncedText }}</template>
              <template v-else-if="controller.teamLoaded.value">{{ stateMeta.description }}</template>
              <template v-else>Chronological upcoming practices, games, and team events.</template>
              <template v-if="coverageText"> · Coverage through {{ coverageText }}</template>
            </p>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <button v-if="canManage && activeTeam" type="button" @click="$emit('open-settings', activeTeam)"
            class="sdl-secondary px-3 py-2 text-xs font-semibold">
            ⚙ Calendar settings
          </button>
          <button type="button" :disabled="controller.teamLoading.value || !activeTeamId" @click="reloadCurrent"
            class="sdl-secondary px-3 py-2 text-xs font-semibold disabled:opacity-50">
            {{ controller.teamLoading.value ? 'Loading…' : 'Reload' }}
          </button>
        </div>
      </header>

      <!-- Multi-Team Pill Selector -->
      <div v-if="teams.length > 1" class="flex items-center gap-1.5 overflow-x-auto pb-0.5" role="group" aria-label="Schedule team selector">
        <button v-for="team in teams" :key="team.id" type="button"
          :aria-pressed="activeTeamId === team.id"
          @click="chooseTeam(team.id)"
          :class="activeTeamId === team.id ? 'sdl-primary' : 'sdl-secondary'"
          class="inline-flex shrink-0 items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold">
          <team-crest :name="team.name" size="xs"></team-crest>
          <span>{{ team.name }}</span>
        </button>
      </div>

      <!-- Non-blocking Notices (e.g. 409 snapshot reloaded) -->
      <p v-if="controller.teamNotice.value" role="status"
        class="rounded-xl border border-cyan-500/40 bg-cyan-950/25 px-3.5 py-2.5 text-xs text-cyan-200">
        {{ controller.teamNotice.value }}
      </p>

      <!-- Stale Snapshot Banner -->
      <p v-if="controller.teamMeta.value?.state === 'stale'" role="status"
        class="rounded-xl border border-amber-500/45 bg-amber-950/25 px-3.5 py-2.5 text-xs text-amber-200">
        Showing the last verified schedule snapshot while waiting for a fresh sync.
        <span v-if="lastSyncedText"> Last synced {{ lastSyncedText }}.</span>
      </p>

      <!-- Refresh In Progress Banner -->
      <p v-if="controller.teamMeta.value?.refreshInProgress && controller.teamMeta.value?.state !== 'syncing'" role="status"
        class="rounded-xl border border-cyan-500/35 bg-cyan-950/20 px-3.5 py-2 text-xs text-cyan-200">
        A calendar refresh is currently in progress. New updates will appear automatically.
      </p>

      <!-- No Authorized Teams -->
      <div v-if="!teams.length" class="sdl-inset p-5 text-sm sdl-muted">
        No authorized teams are available for schedule viewing in this workspace.
      </div>

      <!-- Loading -->
      <p v-else-if="controller.teamLoading.value && !groupedDays.length" role="status"
        class="sdl-inset p-5 text-sm sdl-muted">
        Loading upcoming schedule…
      </p>

      <!-- Error / 403 / 401 -->
      <div v-else-if="controller.teamError.value" role="alert"
        class="space-y-3 rounded-xl border border-rose-600/50 bg-rose-950/30 p-4 text-sm text-rose-200">
        <p>{{ controller.teamError.value }}</p>
        <div class="flex flex-wrap gap-2">
          <button v-if="controller.teamDenied.value" type="button" @click="$emit('refresh-permissions')"
            class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Refresh account permissions</button>
          <button v-else-if="!controller.teamAuthRequired.value" type="button" @click="reloadCurrent"
            class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Retry</button>
        </div>
      </div>

      <!-- Empty / State-Specific Panel -->
      <div v-else-if="!groupedDays.length" class="sdl-inset space-y-2 p-5 text-sm">
        <p class="font-bold text-white">
          <template v-if="controller.teamMeta.value?.state === 'not_configured'">Team calendar not set up yet</template>
          <template v-else-if="controller.teamMeta.value?.state === 'syncing'">Syncing team calendar…</template>
          <template v-else-if="controller.teamMeta.value?.state === 'disconnected'">Team calendar disconnected</template>
          <template v-else-if="controller.teamMeta.value?.state === 'unavailable'">Schedule temporarily unavailable</template>
          <template v-else>No upcoming events in this schedule window</template>
        </p>
        <p class="text-xs leading-relaxed sdl-muted">
          <template v-if="controller.teamMeta.value?.state === 'not_configured'">
            No approved calendar is connected for {{ activeTeam?.name || 'this team' }} yet.
          </template>
          <template v-else-if="controller.teamMeta.value?.state === 'syncing'">
            Initial synchronization is underway. Upcoming events will appear automatically when ready.
          </template>
          <template v-else-if="controller.teamMeta.value?.state === 'disconnected'">
            This team's calendar connection was disconnected. Reconnect an approved calendar in Team Settings to display events.
          </template>
          <template v-else-if="controller.teamMeta.value?.state === 'unavailable'">
            No current schedule snapshot is available (last sync may have expired or lost access). Check Team Settings or try reloading later.
          </template>
          <template v-else>
            There are no ongoing or upcoming events scheduled through {{ coverageText || 'the current coverage period' }}.
          </template>
        </p>
        <button v-if="canManage && activeTeam && ['not_configured', 'disconnected', 'unavailable'].includes(controller.teamMeta.value?.state)"
          type="button" @click="$emit('open-settings', activeTeam)"
          class="sdl-primary mt-2 px-4 py-2 text-xs font-bold">
          Open Calendar settings
        </button>
      </div>

      <!-- Date-Grouped Chronological Event List -->
      <div v-else class="space-y-4">
        <section v-for="group in groupedDays" :key="group.dateKey" class="space-y-2" :aria-label="group.heading">
          <div class="flex items-center gap-2 px-1">
            <h3 class="text-xs font-bold uppercase tracking-wider text-[#8ad66b]">{{ group.heading }}</h3>
            <span class="h-px flex-1 bg-white/10" aria-hidden="true"></span>
          </div>

          <div class="space-y-2">
            <article v-for="item in group.items" :key="item.id"
              class="sdl-inset flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between">
              <div class="min-w-0 flex-1 space-y-1">
                <div class="flex flex-wrap items-center gap-2">
                  <h4 class="break-words text-sm sm:text-base font-bold text-white">{{ item.title }}</h4>
                  <span v-if="item.schedule.isOngoing"
                    class="rounded-full border border-[#8ad66b]/40 bg-[#418b31]/25 px-2 py-0.5 text-[10px] font-bold text-[#8ad66b]">
                    In progress
                  </span>
                </div>

                <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-300">
                  <span v-if="item.schedule.isAllDay"
                    class="rounded-md border border-[#8ad66b]/30 bg-[#418b31]/18 px-2 py-0.5 text-[11px] font-semibold text-[#8ad66b]">
                    {{ item.schedule.timeLabel }}
                  </span>
                  <span v-else class="font-medium text-slate-200">
                    {{ item.schedule.timeLabel }}
                    <span v-if="item.schedule.timeZoneLabel" class="ml-1 text-[11px] text-slate-400">{{ item.schedule.timeZoneLabel }}</span>
                  </span>

                  <span v-if="item.location" class="inline-flex min-w-0 items-center gap-1 text-slate-300">
                    <svg class="h-3.5 w-3.5 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"/><circle cx="12" cy="10" r="3"/></svg>
                    <span class="break-words">{{ item.location }}</span>
                  </span>
                </div>
              </div>

              <div class="flex shrink-0 items-center gap-1.5 rounded-full border border-white/10 bg-[#0d2133]/75 px-2.5 py-1 text-[11px] font-semibold text-slate-200 self-start sm:self-center">
                <team-crest :name="item.teamName" size="xs"></team-crest>
                <span class="max-w-36 truncate">{{ item.teamName }}</span>
              </div>
            </article>
          </div>
        </section>

        <!-- Cursor Pagination -->
        <div v-if="controller.teamNextCursor.value" class="pt-1">
          <button type="button" :disabled="controller.teamLoadingMore.value || controller.teamLoading.value"
            @click="controller.loadMoreTeam()"
            class="sdl-secondary w-full py-3 text-sm font-semibold disabled:opacity-50">
            {{ controller.teamLoadingMore.value ? 'Loading more events…' : 'Load more events' }}
          </button>
        </div>
      </div>
    </section>
  `
};
