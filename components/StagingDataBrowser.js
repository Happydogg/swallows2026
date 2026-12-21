// SDL-UX-004: Authenticated staging player browser, presentation only.
// The coordinator supplies only coach-RPC or verified-guardian scoped rows.
import { TeamCrest } from './TeamCrest.js';
export const StagingDataBrowser = {
  name: 'StagingDataBrowser',
  components: { TeamCrest },
  props: {
    players: { type: Array, required: true },
    mode: { type: String, required: true },
    loading: { type: Boolean, default: false },
    error: { type: String, default: '' },
    videoHere: { type: Boolean, default: false }
  },
  emits: ['navigate', 'open-profile', 'open-video'],
  setup(props) {
    const search = Vue.ref('');
    const visiblePlayers = Vue.computed(() => {
      const term = search.value.trim().toLocaleLowerCase();
      return props.players.filter(player =>
        !term || String(player.preferred_name || '').toLocaleLowerCase().includes(term)
      );
    });
    return { search, visiblePlayers };
  },
  template: `
    <section class="mb-4 space-y-4" aria-label="Live staging player browser">
      <header class="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 class="text-2xl font-black tracking-tight text-white sm:text-3xl">{{ mode === 'coach' ? 'Assigned team players' : 'My family & team' }}</h1>
          <p class="mt-0.5 text-sm sdl-muted">{{ mode === 'coach' ? 'Players in your assigned teams.' : 'Open a player profile, growth stats, or private videos.' }}</p>
        </div>
        <button type="button" @click="$emit('navigate','videos')" class="sdl-secondary px-4 py-2.5 text-sm font-semibold">Open Videos</button>
      </header>

      <p v-if="error" class="rounded-lg border border-rose-600/40 bg-rose-950/40 p-3 text-sm text-rose-300" role="alert">{{ error }}</p>
      <div v-if="players.length > 3" class="flex flex-wrap items-center justify-between gap-3">
        <label class="min-w-0 flex-1 text-sm text-slate-300" for="sdl-staging-player-search">
          <span class="sr-only">Search authorized player names</span>
          <input id="sdl-staging-player-search" v-model="search" type="search" placeholder="Search players..."
            class="w-full min-h-11 rounded-xl border border-slate-600 bg-slate-900 px-4 py-2.5 text-base text-white placeholder-slate-500 outline-none focus:border-cyan-400"/>
        </label>
        <span class="text-xs font-semibold sdl-muted">{{ visiblePlayers.length }} players</span>
      </div>
      <p v-if="loading" role="status" class="sdl-panel p-5 text-sm sdl-muted">Loading player profiles…</p>
      <p v-else-if="!visiblePlayers.length" class="sdl-panel border-dashed p-5 text-sm sdl-muted">
        {{ search ? 'No players match your search.' : 'No linked player profiles are available yet.' }}
      </p>
      <div v-else class="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <article v-for="player in visiblePlayers" :key="(player.team_id || 'family') + ':' + player.id"
          class="sdl-panel space-y-3 p-4">
          <div class="flex items-center gap-3">
            <div class="flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-blue-950 font-black text-cyan-200 shadow-sm">
              <img v-if="player.photo_url" :src="player.photo_url" alt="" class="h-full w-full object-cover object-top" referrerpolicy="no-referrer">
              <span v-else>#{{ player.jersey || '–' }}</span>
            </div>
            <div class="min-w-0 flex-1">
              <h2 class="truncate text-base font-bold text-white">{{ player.preferred_name || 'Unnamed athlete' }}</h2>
              <p class="mt-0.5 flex items-center gap-1.5 truncate text-xs sdl-muted"><team-crest v-if="player.team_name || player.club_name" :name="player.team_name || player.club_name" size="xs"></team-crest><span>#{{ player.jersey || '–' }}<span v-if="player.club_name"> · {{ player.club_name }}</span><span v-if="player.team_name"> · {{ player.team_name }}</span><span v-if="player.position"> · {{ player.position }}</span></span></p>
              <p class="mt-0.5 text-xs sdl-muted">Bats {{ player.bats || '–' }} · Throws {{ player.throws || '–' }}</p>
            </div>
          </div>
          <div class="grid grid-cols-2 gap-2">
            <button type="button" @click="$emit('open-profile', player)"
              :aria-label="'Open ' + (player.preferred_name || 'player') + ' profile'"
              class="sdl-primary px-3 py-2.5 text-sm font-semibold">Profile &amp; growth</button>
            <button type="button" @click="$emit('open-video', player)"
              :aria-label="'Open private videos for ' + (player.preferred_name || 'this player')"
              class="sdl-secondary px-3 py-2.5 text-sm font-semibold">▶ Videos</button>
          </div>
        </article>
      </div>
    </section>
  `
};
