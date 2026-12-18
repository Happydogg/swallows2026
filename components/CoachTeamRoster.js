// SDL-004-006: Separate coach-only roster. No private player profile navigation.
import { TeamCrest } from './TeamCrest.js';
export const CoachTeamRoster = {
  name: 'CoachTeamRoster',
  components: { TeamCrest },
  emits: ['open-review', 'open-profile'],
  setup(props) {
    const selectedTeam=Vue.ref('');
    const search = Vue.ref('');
    const teamOptions=Vue.computed(()=>[...new Map(props.roster.map(p=>[p.team_id,{id:p.team_id,name:p.team_name}])).values()]);
    const displayedRoster = Vue.computed(() => {
      const query = search.value.trim().toLowerCase().replace(/^#/, '');
      return props.roster.filter(player =>
        (!selectedTeam.value || player.team_id === selectedTeam.value)
        && [player.preferred_name, player.jersey].some(value => String(value ?? '').toLowerCase().includes(query))
      );
    });
    const avatarFor = player => {
      const approved=String(player?.photo_url||'');
      if (/^https:\/\//.test(approved) || /^\/assets\/demo-players\/(2[1-9]|3[0-5])\.svg$/.test(approved)) return approved;
      const jersey=String(player?.jersey||'');
      return /^DEMO\s/.test(String(player?.preferred_name||'')) && /^(2[1-9]|3[0-5])$/.test(jersey)
        ? '/assets/demo-players/'+jersey+'.svg' : '';
    };
    return {search,selectedTeam,teamOptions,displayedRoster,avatarFor};
  },
  props: {
    roster: { type: Array, required: true },
    loading: { type: Boolean, required: true },
    error: { type: String, default: '' },
    showTeamFilter: { type: Boolean, default: true },
    showReview: { type: Boolean, default: true }
  },
  template: `
    <section class="space-y-4" aria-label="Coach team roster">
      <header class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex items-center gap-2.5">
          <team-crest v-if="teamOptions.length === 1" :name="teamOptions[0].name" size="sm"></team-crest>
          <div>
            <h2 class="text-2xl font-bold tracking-tight text-white">{{ teamOptions.length === 1 ? teamOptions[0].name : 'Team roster' }}</h2>
            <p class="text-xs sdl-muted">Tap a player to view profile, stats and videos.</p>
          </div>
        </div>
        <span class="rounded-full border border-slate-600 px-3 py-1 text-xs font-semibold sdl-muted">{{ displayedRoster.length }} players</span>
      </header>
      <label v-if="showTeamFilter" class="block text-sm">Team<select v-model="selectedTeam" class="block w-full mt-1 rounded bg-slate-900 p-3"><option value="">All authorized teams</option><option v-for="team in teamOptions" :key="team.id" :value="team.id">{{ team.name }}</option></select></label>
      <label class="block text-sm">Search by name or jersey
        <input v-model="search" type="search" class="mt-2 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2" placeholder="Name or jersey number">
      </label>
      <p v-if="error" class="text-rose-300 text-sm" role="alert">{{ error }}</p>
      <p v-if="loading" class="text-slate-400 text-sm" role="status">Loading your team roster…</p>
      <div v-else-if="!displayedRoster.length" class="rounded-xl border border-slate-700 bg-slate-800 p-6 text-slate-400 text-center">
        {{ roster.length ? 'No players match these filters.' : 'No players assigned to your coached teams.' }}
      </div>
      <div v-else class="grid grid-cols-1 gap-3 md:grid-cols-2">
        <article v-for="player in displayedRoster" :key="player.team_id + ':' + player.id"
          class="sdl-panel flex flex-col justify-between gap-3 p-4">
          <div class="flex items-center gap-3">
            <img v-if="avatarFor(player)" :src="avatarFor(player)" alt="" class="h-14 w-14 shrink-0 rounded-xl border border-blue-400/40 bg-blue-950 object-cover"/>
            <span v-else class="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-slate-600 bg-blue-950 font-mono text-base font-black text-cyan-200">#{{ player.jersey || '–' }}</span>
            <div class="min-w-0 flex-1">
              <div class="flex items-center gap-2">
                <span class="truncate text-base font-bold text-white">{{ player.preferred_name }}</span>
                <span v-if="avatarFor(player)" class="shrink-0 font-mono text-xs font-semibold text-blue-300">#{{ player.jersey ?? '–' }}</span>
              </div>
              <p class="truncate text-xs sdl-muted">{{ player.team_name }}<span v-if="player.position"> · {{ player.position }}</span></p>
              <p class="mt-0.5 text-xs sdl-muted">B {{ player.bats || '–' }} / T {{ player.throws || '–' }}<span v-if="avatarFor(player).startsWith('/assets/demo-players/')" class="ml-1.5 rounded bg-amber-950/50 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300">Demo</span></p>
            </div>
          </div>
          <div class="flex flex-wrap gap-2">
            <button type="button" @click="$emit('open-profile',player)" :aria-label="'Open '+player.preferred_name+' player profile'" class="sdl-primary flex-1 px-3 py-2 text-sm font-semibold">Profile →</button>
            <button v-if="showReview" type="button" @click="$emit('open-review',player.team_id)" class="sdl-secondary px-3 py-2 text-sm font-semibold">Review</button>
          </div>
        </article>
      </div>
    </section>
  `
};
