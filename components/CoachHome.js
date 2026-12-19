// SDL-UX-002: Coach-first, read-only summary of a server-scoped roster.
// This dashboard does not invent team averages from roster rows.
import { TeamCrest } from './TeamCrest.js';
import { CalendarHomeWidget } from './CalendarHomeWidget.js';

export const CoachHome = {
  name: 'CoachHome',
  components: { TeamCrest, CalendarHomeWidget },
  props: {
    roster: { type: Array, required: true },
    loading: { type: Boolean, default: false },
    error: { type: String, default: '' },
    authorizedTeamCount: { type: Number, default: null },
    organizations: { type: Array, default: () => [] },
    teams: { type: Array, default: () => [] },
    selectedOrganizationId: { type: String, default: '' },
    selectedTeamId: { type: String, default: '' },
    calendarEnabled: { type: Boolean, default: false },
    calendarController: { type: Object, default: null }
  },
  emits: ['navigate', 'open-profile', 'open-video', 'select-team', 'open-schedule', 'refresh-permissions'],
  setup(props) {
    const teamCount = Vue.computed(() => props.authorizedTeamCount ?? new Set(props.roster.map(p => p.team_id).filter(Boolean)).size);
    const preview = Vue.computed(() => props.roster.slice(0, 6));
    const activeTeam = Vue.computed(() => props.teams.find(t => t.id === props.selectedTeamId) || (props.teams.length === 1 ? props.teams[0] : null));
    const activeOrg = Vue.computed(() => {
      const orgId = activeTeam.value?.organization_id || props.selectedOrganizationId;
      return props.organizations.find(o => o.id === orgId) || (props.organizations.length === 1 ? props.organizations[0] : null);
    });
    const bannerTitle = Vue.computed(() => activeTeam.value?.name || (teamCount.value > 1 ? `${teamCount.value} Assigned Teams` : 'Team overview'));
    const bannerEyebrow = Vue.computed(() => activeOrg.value?.name || (props.organizations.length > 1 ? `${props.organizations.length} Authorized Clubs` : 'Team overview'));
    const crestName = Vue.computed(() => activeTeam.value?.name || activeOrg.value?.name || props.roster[0]?.team_name || 'Team');
    const teamCards = Vue.computed(() => {
      if (props.teams.length <= 1 || props.selectedTeamId) return [];
      const counts = new Map();
      for (const p of props.roster) if (p.team_id) counts.set(p.team_id, (counts.get(p.team_id) || 0) + 1);
      return props.teams.map(t => ({ ...t, count: counts.get(t.id) || 0 }));
    });
    const avatarFor = player => {
      const approved = String(player?.photo_url || '');
      if (/^https:\/\//.test(approved) || /^\/assets\/demo-players\/(2[1-9]|3[0-5])\.svg$/.test(approved)) return approved;
      const jersey = String(player?.jersey || '');
      return /^DEMO\s/.test(String(player?.preferred_name || '')) && /^(2[1-9]|3[0-5])$/.test(jersey)
        ? '/assets/demo-players/' + jersey + '.svg' : '';
    };
    const firstName = name => String(name || 'Player').trim().split(/\s+/)[0] || 'Player';
    return { teamCount, preview, activeTeam, bannerTitle, bannerEyebrow, crestName, teamCards, avatarFor, firstName };
  },
  template: `
  <section class="space-y-4" aria-label="Coach home">
    <h1 class="sr-only">Team overview</h1>
    <!-- Team / Club Pride Banner -->
    <header class="sd-dark-region sd-navy-hero sdl-panel flex flex-wrap items-center justify-between gap-3 p-4 sm:p-5">
      <div class="flex min-w-0 items-center gap-3.5">
        <team-crest :name="crestName" size="lg"></team-crest>
        <div class="min-w-0">
          <p class="truncate text-xs font-bold uppercase tracking-widest text-emerald-300">{{ bannerEyebrow }}</p>
          <h2 class="truncate text-2xl font-black tracking-tight text-white">{{ bannerTitle }}</h2>
          <p class="mt-0.5 text-xs text-slate-200">{{ loading ? 'Loading roster…' : roster.length + ' player' + (roster.length === 1 ? '' : 's') + (teamCount > 1 && !activeTeam ? ' across ' + teamCount + ' teams' : '') }}</p>
        </div>
      </div>
      <button type="button" @click="$emit('navigate','team')" class="sdl-primary px-4 py-2.5 text-sm font-bold">Open roster</button>
    </header>

    <p v-if="error" class="rounded-xl border border-rose-700/60 bg-rose-950/30 p-3 text-sm text-rose-200" role="alert">{{ error }}</p>

    <!-- Multi-Team Jump Cards (only shown when coach has multiple teams and is viewing All) -->
    <div v-if="teamCards.length" class="space-y-2" aria-label="Jump to a team">
      <h2 class="text-xs font-bold uppercase tracking-wider sdl-muted">Jump to a team</h2>
      <div class="grid grid-cols-2 gap-2.5 sm:grid-cols-3">
        <button v-for="team in teamCards" :key="team.id" type="button" @click="$emit('select-team', team.id)"
          class="sdl-panel flex min-h-14 items-center gap-2.5 p-3 text-left transition hover:border-emerald-500/60">
          <team-crest :name="team.name" size="sm"></team-crest>
          <span class="min-w-0 flex-1">
            <span class="block truncate text-sm font-bold text-white">{{ team.name }}</span>
            <span class="block text-xs sdl-muted">{{ team.count }} player{{ team.count === 1 ? '' : 's' }}</span>
          </span>
          <span aria-hidden="true" class="text-slate-400">›</span>
        </button>
      </div>
    </div>

    <!-- CAL-04: Upcoming Schedule across assigned teams (max 3 events) -->
    <calendar-home-widget v-if="calendarEnabled && calendarController"
      :controller="calendarController"
      :title="activeTeam ? activeTeam.name + ' Upcoming Schedule' : 'Upcoming Team Schedule'"
      variant="coach"
      @open-schedule="$emit('open-schedule')"
      @refresh-permissions="$emit('refresh-permissions')"></calendar-home-widget>

    <!-- Circular Player Photo Strip (Photo-First Roster Preview) -->
    <div class="sdl-panel space-y-3 p-4 sm:p-5">
      <div class="flex items-center justify-between gap-2">
        <h2 class="sdl-section-title">{{ activeTeam ? activeTeam.name + ' roster' : 'Player shortcuts' }}</h2>
        <button type="button" @click="$emit('navigate','team')" class="text-xs font-bold text-cyan-300 hover:underline">See all {{ loading ? '' : roster.length }} ›</button>
      </div>
      <p v-if="loading" class="text-sm sdl-muted" role="status">Loading authorized players…</p>
      <p v-else-if="!roster.length" class="sdl-inset border-dashed p-5 text-sm sdl-muted">No players are available in your verified team roster yet.</p>
      <div v-else class="flex gap-3 overflow-x-auto pb-1">
        <button v-for="player in preview" :key="player.team_id + ':' + player.id" type="button"
          @click="$emit('open-profile', player)"
          :aria-label="'Open ' + player.preferred_name + ' player profile'"
          class="group flex w-16 shrink-0 flex-col items-center gap-1.5 text-center focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
          <span class="relative block h-14 w-14">
            <img v-if="avatarFor(player)" :src="avatarFor(player)" alt=""
              class="h-14 w-14 rounded-full border-2 border-emerald-500/50 object-cover object-top shadow-sm transition group-hover:scale-105"/>
            <span v-else class="grid h-14 w-14 place-items-center rounded-full border-2 border-slate-600 bg-blue-950 font-mono text-sm font-black text-cyan-200">#{{ player.jersey || '–' }}</span>
            <span v-if="avatarFor(player)" class="absolute -bottom-1 -right-0.5 rounded-full bg-[#073456] px-1.5 py-0.5 font-mono text-[10px] font-bold text-white shadow">{{ player.jersey || '–' }}</span>
          </span>
          <span class="w-full truncate text-xs font-semibold text-white">{{ firstName(player.preferred_name) }}</span>
        </button>
        <button v-if="roster.length > preview.length" type="button" @click="$emit('navigate','team')"
          class="flex w-16 shrink-0 flex-col items-center gap-1.5 text-center">
          <span class="grid h-14 w-14 place-items-center rounded-full border-2 border-dashed border-slate-500 bg-slate-800/60 text-xs font-bold sdl-muted">+{{ roster.length - preview.length }}</span>
          <span class="text-xs font-medium sdl-muted">More</span>
        </button>
      </div>
    </div>

    <!-- Compact Quick Access Tiles -->
    <div class="grid grid-cols-2 gap-3">
      <button type="button" @click="$emit('navigate','stats')" class="sdl-panel flex min-h-14 items-center justify-between gap-2 p-4 text-left text-sm font-bold transition hover:border-emerald-500/60">
        <span>📊 Stats</span><span aria-hidden="true" class="sdl-muted">›</span>
      </button>
      <button type="button" @click="$emit('navigate','videos')" class="sdl-panel flex min-h-14 items-center justify-between gap-2 p-4 text-left text-sm font-bold transition hover:border-emerald-500/60">
        <span>🎬 Videos</span><span aria-hidden="true" class="sdl-muted">›</span>
      </button>
    </div>
  </section>
  `
};
