// GEM-SDL-UX-004B-01: Consolidated Guardian Athlete History V1 UI.
// Keys selection by permanent athlete_id, filters by club/team/date/record-type (no season filter),
// preserves unknown dates & unattributed teams, prevents duplicate measurement counts,
// and gates video playback strictly by backend V1 indicators.
import { TeamCrest } from './TeamCrest.js';

const KIND_LABELS = Object.freeze({
  enrollment: 'Club Enrollment',
  membership: 'Team Assignment',
  official: 'Official Result',
  parent: 'Parent Submission',
  growth: 'Growth',
  measurement: 'Other Measurement',
  video: 'Video'
});

const STATUS_BADGE = Object.freeze({
  official: 'border-[#8ad66b]/40 bg-[#418b31]/22 text-[#8ad66b]',
  approved: 'border-[#8ad66b]/40 bg-[#418b31]/22 text-[#8ad66b]',
  active: 'border-[#8ad66b]/35 bg-[#418b31]/18 text-[#8ad66b]',
  pending: 'border-cyan-400/40 bg-cyan-950/40 text-cyan-200',
  historical: 'border-slate-500/50 bg-slate-800/70 text-slate-200',
  ended: 'border-slate-500/50 bg-slate-800/70 text-slate-300',
  unattested: 'border-amber-400/35 bg-amber-950/30 text-amber-200',
  correction_requested: 'border-amber-400/40 bg-amber-950/35 text-amber-200',
  invalidated: 'border-rose-500/45 bg-rose-950/35 text-rose-200',
  superseded: 'border-slate-500/50 bg-slate-900 text-slate-400 line-through',
  rejected: 'border-rose-500/45 bg-rose-950/35 text-rose-200'
});

export const AthleteHistoryPanel = {
  name: 'AthleteHistoryPanel',
  components: { TeamCrest },
  props: {
    controller: { type: Object, required: true }
  },
  emits: ['refresh-permissions'],
  setup(props) {
    const kindLabels = KIND_LABELS;

    const statusBadgeClass = status =>
      STATUS_BADGE[String(status || '').toLowerCase()] || 'border-white/15 bg-white/5 text-slate-300';

    const statusLabel = item => {
      if (item.kind === 'official') {
        const s = item.data?.status;
        if (s === 'official') return 'Official (current)';
        if (s === 'historical') return 'Historical';
        if (s === 'invalidated') return 'Invalidated';
        if (s === 'superseded') return 'Superseded';
        return s || 'Official';
      }
      if (item.kind === 'parent') {
        if (item.data?.superseded_by) return 'Superseded';
        const s = item.data?.status;
        if (s === 'approved') return 'Approved submission';
        if (s === 'pending') return 'Pending coach review';
        if (s === 'correction_requested') return 'Correction requested';
        if (s === 'rejected') return 'Rejected';
        return s || 'Pending';
      }
      if (item.kind === 'measurement') return 'Unattested';
      if (item.kind === 'growth') return item.data?.recorded_role ? `Recorded by ${item.data.recorded_role}` : 'Growth record';
      if (item.kind === 'enrollment' || item.kind === 'membership') {
        return item.data?.status === 'active' ? 'Active' : (item.data?.status || 'Historical');
      }
      if (item.kind === 'video') return item.data?.status || 'Recorded';
      return '';
    };

    const hasActiveFilters = Vue.computed(() => {
      const f = props.controller.filters.value;
      return Boolean(f.clubId || f.teamId || f.from || f.to || f.types.length);
    });

    const formatMetricKey = key => String(key || '').replaceAll('_', ' ');

    function onClubChange(event) {
      void props.controller.updateFilters({ clubId: event.target.value });
    }
    function onTeamChange(event) {
      void props.controller.updateFilters({ teamId: event.target.value });
    }
    function onFromChange(event) {
      void props.controller.updateFilters({ from: event.target.value });
    }
    function onToChange(event) {
      void props.controller.updateFilters({ to: event.target.value });
    }

    async function ensureInitialized() {
      if (props.controller.athletesLoaded.value || props.controller.athletesLoading.value ||
          props.controller.denied.value || props.controller.authRequired.value || props.controller.error.value) {
        return;
      }
      const ok = await props.controller.loadAthletes();
      if (ok && props.controller.selectedAthleteId.value && !props.controller.loaded.value && !props.controller.loading.value) {
        await props.controller.loadHistory({ append: false });
      }
    }

    async function refreshHistory() {
      if (props.controller.loading.value || props.controller.athletesLoading.value) return;
      if (!props.controller.selectedAthleteId.value) {
        const ok = await props.controller.loadAthletes();
        if (ok && props.controller.selectedAthleteId.value) {
          await props.controller.loadHistory({ append: false });
        }
        return;
      }
      await props.controller.loadHistory({ append: false });
    }

    if (typeof Vue.getCurrentInstance === 'function' && Vue.getCurrentInstance() && typeof Vue.onMounted === 'function') {
      Vue.onMounted(() => { void ensureInitialized(); });
    }

    return {
      kindLabels,
      statusBadgeClass,
      statusLabel,
      hasActiveFilters,
      formatMetricKey,
      onClubChange,
      onTeamChange,
      onFromChange,
      onToChange,
      refreshHistory
    };
  },
  template: `
    <section class="sdl-panel space-y-4 p-4 sm:p-5" aria-label="Consolidated athlete history">
      <header class="flex flex-wrap items-start justify-between gap-3">
        <div class="min-w-0">
          <p class="text-[11px] font-bold uppercase tracking-wider text-[#8ad66b]">Permanent Athlete Record</p>
          <h2 class="mt-0.5 text-lg sm:text-xl font-black tracking-tight text-white">Consolidated Family History</h2>
          <p class="mt-0.5 text-xs sdl-muted">
            One unified timeline across every club and team, keyed by permanent athlete identity.
          </p>
        </div>
        <button type="button"
          :disabled="controller.loading.value || controller.athletesLoading.value || controller.denied.value || controller.authRequired.value"
          @click="refreshHistory"
          class="sdl-secondary px-3.5 py-2 text-xs font-semibold disabled:opacity-50">
          {{ controller.loading.value || controller.athletesLoading.value ? 'Loading…' : 'Refresh history' }}
        </button>
      </header>

      <!-- Permanent Athlete Selector (1 chip per athlete_id even across multiple clubs) -->
      <div v-if="controller.athletes.value.length" class="flex flex-wrap items-center gap-2" role="group" aria-label="Select athlete">
        <button v-for="athlete in controller.athletes.value" :key="athlete.athlete_id" type="button"
          :aria-pressed="controller.selectedAthleteId.value === athlete.athlete_id"
          @click="controller.selectAthlete(athlete.athlete_id)"
          :class="controller.selectedAthleteId.value === athlete.athlete_id ? 'sdl-primary' : 'sdl-secondary'"
          class="rounded-full px-3.5 py-2 text-xs font-bold">
          {{ athlete.preferred_name || 'Verified athlete' }}
        </button>
        <button v-if="controller.athletesNextAfter.value" type="button"
          :disabled="controller.athletesLoading.value"
          @click="controller.loadAthletes({ append: true })"
          class="sdl-secondary rounded-full px-3 py-2 text-xs font-semibold disabled:opacity-50">
          More athletes
        </button>
      </div>

      <!-- Access Denied / Session Expired / Error -->
      <div v-if="controller.error.value" role="alert"
        class="space-y-2.5 rounded-xl border border-rose-600/50 bg-rose-950/30 p-3.5 text-xs text-rose-200">
        <p>{{ controller.error.value }}</p>
        <div class="flex flex-wrap gap-2">
          <button v-if="controller.denied.value" type="button" @click="$emit('refresh-permissions')"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Refresh account permissions</button>
          <button v-else-if="!controller.authRequired.value && controller.selectedAthleteId.value" type="button"
            @click="controller.loadHistory({ append: false })"
            class="sdl-secondary px-3 py-1.5 text-xs font-semibold">Retry</button>
        </div>
      </div>

      <!-- Filters: Club, Team, Date Bounds (Inclusive), Record Types — NO season filter -->
      <div v-if="controller.selectedAthleteId.value && !controller.denied.value && !controller.authRequired.value"
        class="sdl-inset space-y-3 p-3.5" aria-label="History filters">
        <div class="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
          <label class="block text-xs font-semibold text-slate-300">Club
            <select :value="controller.filters.value.clubId" @change="onClubChange"
              class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">All clubs</option>
              <option v-for="club in controller.knownClubs.value" :key="club.id" :value="club.id">{{ club.name }}</option>
            </select>
          </label>
          <label class="block text-xs font-semibold text-slate-300">Team
            <select :value="controller.filters.value.teamId" @change="onTeamChange"
              class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white">
              <option value="">All teams (including unattributed)</option>
              <option v-for="team in controller.availableTeamsForClub.value" :key="team.id" :value="team.id">{{ team.name }}</option>
            </select>
          </label>
          <label class="block text-xs font-semibold text-slate-300">From date
            <input type="date" :value="controller.filters.value.from" @change="onFromChange"
              class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
          </label>
          <label class="block text-xs font-semibold text-slate-300">To date
            <input type="date" :value="controller.filters.value.to" @change="onToChange"
              class="mt-1 block min-h-11 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-sm text-white" />
          </label>
        </div>

        <div class="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by record type">
          <button v-for="kind in controller.historyKinds" :key="kind" type="button"
            :aria-pressed="controller.filters.value.types.includes(kind)"
            @click="controller.toggleTypeFilter(kind)"
            :class="controller.filters.value.types.includes(kind) ? 'border-[#8ad66b]/45 bg-[#418b31]/25 text-[#8ad66b] font-bold' : 'border-white/10 bg-[#0d2133]/70 text-slate-300 font-medium'"
            class="min-h-9 rounded-full border px-3 py-1 text-xs transition">
            {{ kindLabels[kind] }}
          </button>
          <button v-if="hasActiveFilters" type="button" @click="controller.clearFilters()"
            class="ml-auto text-xs font-semibold text-[#8ad66b] hover:underline px-2 py-1">
            Reset filters
          </button>
        </div>

        <!-- Deduplicated Progression Counter -->
        <p v-if="controller.loaded.value" class="text-[11px] sdl-muted">
          Showing {{ controller.items.value.length }} timeline record{{ controller.items.value.length === 1 ? '' : 's' }}
          · {{ controller.progressionItems.value.length }} unique measurement{{ controller.progressionItems.value.length === 1 ? '' : 's' }} in progression (linked approved parent submissions and official records counted once).
        </p>
      </div>

      <!-- Transient Authorized Media Player -->
      <div v-if="controller.playbackUrl.value || controller.playbackBusy.value || controller.playbackError.value"
        class="sdl-inset space-y-2.5 border-[#8ad66b]/35 p-3.5" aria-label="Authorized video playback">
        <div class="flex items-center justify-between gap-2">
          <p class="text-xs font-bold text-white">Authorized Video Playback</p>
          <button type="button" @click="controller.clearPlayback()" class="sdl-secondary px-2.5 py-1 text-xs font-semibold">Close player</button>
        </div>
        <p v-if="controller.playbackBusy.value" role="status" class="text-xs sdl-muted">Loading authorized video stream…</p>
        <p v-if="controller.playbackError.value" role="alert" class="text-xs text-amber-200">{{ controller.playbackError.value }}</p>
        <video v-if="controller.playbackUrl.value" :src="controller.playbackUrl.value" controls playsinline
          class="max-h-72 w-full rounded-xl bg-black"></video>
      </div>

      <!-- Loading & Empty States -->
      <p v-if="controller.athletesLoading.value && !controller.athletes.value.length" role="status" class="sdl-inset p-5 text-sm sdl-muted">
        Loading linked athletes…
      </p>
      <p v-else-if="controller.loading.value && !controller.items.value.length" role="status" class="sdl-inset p-5 text-sm sdl-muted">
        Loading consolidated athlete history…
      </p>
      <p v-else-if="controller.athletesLoaded.value && !controller.athletes.value.length && !controller.error.value" class="sdl-inset p-5 text-sm sdl-muted">
        No verified linked athletes are available for Family History yet.
      </p>
      <p v-else-if="controller.loaded.value && !controller.items.value.length" class="sdl-inset p-5 text-sm sdl-muted">
        No records match the current filters for this athlete.
      </p>

      <!-- Timeline Items (keyed by kind:id) -->
      <div v-else-if="controller.items.value.length" class="space-y-2.5">
        <article v-for="item in controller.items.value" :key="item.key"
          class="sdl-inset space-y-2 p-3.5">
          <div class="flex flex-wrap items-center justify-between gap-2">
            <div class="flex flex-wrap items-center gap-1.5">
              <span class="rounded-md border border-white/15 bg-[#103857] px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-200">
                {{ kindLabels[item.kind] }}
              </span>
              <span :class="statusBadgeClass(item.data?.superseded_by ? 'superseded' : item.data?.status)"
                class="rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">
                {{ statusLabel(item) }}
              </span>
            </div>
            <span class="text-xs font-semibold text-slate-300">
              {{ item.date || 'Date unknown' }}
            </span>
          </div>

          <!-- Record-Type Specific Content -->
          <div class="space-y-1 text-sm">
            <template v-if="item.kind === 'enrollment'">
              <p class="font-bold text-white">{{ item.club_name || 'Club enrollment' }}</p>
              <p class="text-xs sdl-muted">
                Started {{ item.data.started_at || 'unknown' }}
                <template v-if="item.data.ended_at"> · Ended {{ item.data.ended_at }}</template>
                <template v-if="!item.player_id"> · Legacy enrollment record</template>
              </p>
            </template>

            <template v-else-if="item.kind === 'membership'">
              <p class="font-bold text-white">
                {{ item.team_name || 'Team assignment' }}
                <span v-if="item.data.jersey !== null" class="ml-1.5 rounded-full bg-[#103857] px-2 py-0.5 font-mono text-xs text-[#8ad66b]">#{{ item.data.jersey }}</span>
                <span v-if="item.data.position" class="ml-1 text-xs font-semibold text-slate-300">· {{ item.data.position }}</span>
              </p>
              <p class="text-xs sdl-muted">
                Active from {{ item.data.start_date || 'unknown' }}
                <template v-if="item.data.end_date"> to {{ item.data.end_date }}</template>
              </p>
            </template>

            <template v-else-if="item.kind === 'official'">
              <p class="font-bold text-white">
                <span class="capitalize">{{ formatMetricKey(item.data.metric || item.data.protocol_id || 'Official metric') }}</span>
                <template v-if="item.data.value !== null && !['invalidated', 'superseded'].includes(item.data.status)">
                  · <span class="text-[#8ad66b] tabular-nums">{{ item.data.value }} {{ item.data.unit || '' }}</span>
                </template>
                <template v-else>
                  · <span class="text-xs font-normal text-slate-400">Value {{ item.data.status }}</span>
                </template>
              </p>
              <p v-if="item.data.protocol_id" class="text-xs sdl-muted">Protocol: {{ item.data.protocol_id }}</p>
            </template>

            <template v-else-if="item.kind === 'parent'">
              <p class="font-bold text-white">
                <span class="capitalize">{{ formatMetricKey(item.data.metric || item.data.protocol_id || 'Parent metric') }}</span>
                <template v-if="item.data.value !== null">
                  · <span class="tabular-nums">{{ item.data.value }} {{ item.data.unit || '' }}</span>
                </template>
              </p>
              <p class="text-xs sdl-muted">
                {{ item.data.submitted_by_you ? 'Submitted by you' : 'Submitted by guardian' }}
                <template v-if="controller.linkedOfficialBySubmissionId.value[item.id]">
                  · Linked to official result (counted once in progression)
                </template>
              </p>
            </template>

            <template v-else-if="item.kind === 'growth'">
              <p class="font-bold text-white">
                Height {{ item.data.height_cm !== null ? item.data.height_cm + ' cm' : '—' }}
                · Weight {{ item.data.weight_kg !== null ? item.data.weight_kg + ' kg' : '—' }}
              </p>
              <p class="text-xs sdl-muted">Private family growth record · Rev {{ item.data.revision ?? '—' }}</p>
            </template>

            <template v-else-if="item.kind === 'measurement'">
              <p class="font-bold text-white">Session measurements (unattested)</p>
              <div class="flex flex-wrap gap-1.5 pt-0.5">
                <span v-for="(val, key) in item.data.metrics" :key="key"
                  class="rounded-lg border border-white/10 bg-[#0d2133] px-2.5 py-1 text-xs text-slate-200">
                  <span class="capitalize text-slate-400">{{ formatMetricKey(key) }}:</span>
                  <strong class="ml-1 tabular-nums text-white">{{ val }}</strong>
                </span>
              </div>
            </template>

            <template v-else-if="item.kind === 'video'">
              <p class="font-bold capitalize text-white">{{ item.data.category }} video</p>
              <p class="text-xs sdl-muted">
                Submitted {{ item.occurred_at || item.date || 'date unknown' }}
                · Recording date: {{ item.data.recording_date || 'Not recorded' }}
              </p>
            </template>
          </div>

          <!-- Provenance Footer (Preserves null club/team attribution) -->
          <div class="flex flex-wrap items-center justify-between gap-2 border-t border-white/10 pt-2 text-[11px] text-slate-400">
            <div class="flex flex-wrap items-center gap-2">
              <span class="inline-flex items-center gap-1 font-semibold text-slate-300">
                <team-crest v-if="item.club_name" :name="item.club_name" size="xs"></team-crest>
                <span>{{ item.club_name || 'Club unattributed' }}</span>
              </span>
              <span>·</span>
              <span>{{ item.team_name || 'Team unattributed' }}</span>
            </div>

            <!-- V1 Video / Evidence Playback Controls (Strictly Gated) -->
            <div v-if="item.kind === 'video' || item.data?.evidence_video_id" class="flex flex-wrap items-center gap-1.5">
              <button v-if="controller.canPlayPrivate(item)" type="button"
                @click="controller.playHistoryMedia(item, 'private')"
                class="sdl-primary px-3 py-1 text-[11px] font-bold">
                ▶ Play private
              </button>
              <button v-if="controller.sharedTeamFor(item)" type="button"
                @click="controller.playHistoryMedia(item, 'shared')"
                class="sdl-secondary px-3 py-1 text-[11px] font-semibold">
                ▶ Play shared
              </button>
              <span v-if="!controller.canPlayPrivate(item) && !controller.sharedTeamFor(item)"
                class="rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-[11px] text-slate-400">
                Playback unavailable for this historical record
              </span>
            </div>
          </div>
        </article>

        <!-- Opaque Keyset Pagination -->
        <button v-if="controller.nextCursor.value" type="button"
          :disabled="controller.loadingMore.value || controller.loading.value"
          @click="controller.loadMore()"
          class="sdl-secondary w-full py-3 text-sm font-semibold disabled:opacity-50">
          {{ controller.loadingMore.value ? 'Loading more records…' : 'Load more history' }}
        </button>
      </div>
    </section>
  `
};
