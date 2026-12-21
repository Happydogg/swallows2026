// SDL-UX-002 / Stitch Modern: Personal-first family home. Scoped guardian players only.
// Player cards and recent updates use authorized projections only. No fake schedules or estimated values.
import { TeamCrest } from './TeamCrest.js';

function playerInitials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'PL';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function firstNameOf(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  return parts[0] || 'Player';
}

function greetingNameFromEmail(email) {
  const raw = String(email || '').trim().split('@')[0] || '';
  const token = raw.split(/[._+-]+/).filter(Boolean)[0] || '';
  if (!token || token.length < 2 || /^\d+$/.test(token)) return '';
  return token.charAt(0).toUpperCase() + token.slice(1).toLowerCase();
}

function timeGreeting() {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

export const ParentHome = {
  name: 'ParentHome',
  components: { TeamCrest },
  props: {
    players: { type: Array, required: true },
    loading: { type: Boolean, default: false },
    canEditPhoto: { type: Function, default: null },
    accountEmail: { type: String, default: '' },
    recentUpdates: { type: Array, default: () => [] },
    recentUpdatesLoading: { type: Boolean, default: false },
    mediaAvailable: { type: Boolean, default: false },
    athleteV1Enabled: { type: Boolean, default: false }
  },
  emits: ['navigate', 'edit-photo', 'open-video', 'open-profile', 'open-history'],
  setup(props, { emit }) {
    const selectedChildId = Vue.ref('all');
    const failedPhotos = Vue.reactive({});
    const selectedClubProfileIds = Vue.reactive({});

    // Group linked club player profiles by permanent athlete_id so one athlete enrolled
    // in multiple clubs/teams appears once in Family selection while preserving club profiles.
    const athleteCards = Vue.computed(() => {
      const grouped = new Map();
      for (const player of (props.players || [])) {
        if (!player) continue;
        const key = player.athlete_id || player.id;
        if (!grouped.has(key)) {
          grouped.set(key, {
            ...player,
            selectionKey: key,
            athlete_id: player.athlete_id || null,
            clubProfiles: [],
            clubLabels: [],
            playerIds: []
          });
        }
        const entry = grouped.get(key);
        if (!entry.photo_url && player.photo_url) entry.photo_url = player.photo_url;
        if (!entry.playerIds.includes(player.id)) {
          entry.playerIds.push(player.id);
          entry.clubProfiles.push(player);
        }
        const label = [player.club_name, player.team_name].filter(Boolean).join(' · ') || player.team_name || player.club_name;
        if (label && !entry.clubLabels.includes(label)) entry.clubLabels.push(label);
      }
      return [...grouped.values()];
    });

    Vue.watch(athleteCards, list => {
      if (selectedChildId.value !== 'all' && !(list || []).some(p => p.selectionKey === selectedChildId.value || p.id === selectedChildId.value)) {
        selectedChildId.value = 'all';
      }
      const validKeys = new Set();
      for (const card of (list || [])) {
        validKeys.add(card.selectionKey);
        const current = selectedClubProfileIds[card.selectionKey];
        if (current && !card.clubProfiles.some(p => p.id === current)) {
          delete selectedClubProfileIds[card.selectionKey];
        }
      }
      for (const key of Object.keys(selectedClubProfileIds)) {
        if (!validKeys.has(key)) delete selectedClubProfileIds[key];
      }
    });

    function activeClubProfile(card) {
      const profiles = card?.clubProfiles || [];
      if (!profiles.length) return card;
      const selectedId = selectedClubProfileIds[card.selectionKey];
      return profiles.find(profile => profile.id === selectedId) || profiles[0];
    }

    function selectClubProfile(card, profileId) {
      if (!card?.selectionKey || !profileId) return;
      if ((card.clubProfiles || []).some(profile => profile.id === profileId)) {
        selectedClubProfileIds[card.selectionKey] = profileId;
      }
    }

    function clubProfileLabel(profile, index = 0) {
      const parts = [];
      if (profile?.club_name) parts.push(profile.club_name);
      if (profile?.team_name) parts.push(profile.team_name);
      const base = parts.join(' · ') || `Club ${index + 1}`;
      return profile?.jersey ? `${base} (#${profile.jersey})` : base;
    }

    const greetingHeading = Vue.computed(() => {
      const name = greetingNameFromEmail(props.accountEmail);
      return name ? `${timeGreeting()}, ${name}` : `${timeGreeting()}`;
    });

    const visiblePlayers = Vue.computed(() => {
      const list = athleteCards.value;
      if (selectedChildId.value === 'all') return list;
      return list.filter(p => p.selectionKey === selectedChildId.value || p.id === selectedChildId.value);
    });

    const filteredUpdates = Vue.computed(() => {
      const updates = props.recentUpdates || [];
      if (selectedChildId.value === 'all') return updates.slice(0, 4);
      const active = athleteCards.value.find(p => p.selectionKey === selectedChildId.value || p.id === selectedChildId.value);
      const allowedPlayerIds = new Set(active ? active.playerIds : [selectedChildId.value]);
      return updates.filter(u => allowedPlayerIds.has(u.playerId)).slice(0, 4);
    });

    const childNamesSummary = Vue.computed(() => {
      const names = (visiblePlayers.value || []).map(p => firstNameOf(p.preferred_name)).filter(Boolean);
      if (!names.length) return 'your players';
      if (names.length === 1) return names[0];
      if (names.length === 2) return `${names[0]} & ${names[1]}`;
      return `${names.slice(0, -1).join(', ')} & ${names[names.length - 1]}`;
    });

    const playerGridClass = Vue.computed(() => {
      const count = visiblePlayers.value.length;
      if (count <= 1) return 'grid-cols-1 max-w-md';
      if (count === 2) return 'grid-cols-2';
      return 'grid-cols-2 lg:grid-cols-3';
    });

    function playerMeta(player) {
      if (player?.clubProfiles?.length > 1) {
        const clubCount = `${player.clubProfiles.length} clubs`;
        return player.clubLabels?.length ? `${clubCount} · ${player.clubLabels.join(' / ')}` : clubCount;
      }
      const parts = [];
      if (player?.team_name) parts.push(player.team_name);
      if (player?.position) parts.push(player.position);
      if (!parts.length && (player?.bats || player?.throws)) {
        parts.push(`B ${player.bats || '–'} / T ${player.throws || '–'}`);
      }
      return parts.join(' · ') || 'Verified player profile';
    }

    function openUpdate(update) {
      const player = (props.players || []).find(p => p.id === update?.playerId);
      if (!player) return;
      if (update.kind === 'video') emit('open-video', player);
      else emit('open-profile', player);
    }

    function markPhotoFailed(id) {
      if (id) failedPhotos[id] = true;
    }

    return {
      selectedChildId, failedPhotos, selectedClubProfileIds, athleteCards, greetingHeading, visiblePlayers,
      filteredUpdates, childNamesSummary, playerGridClass,
      playerInitials, firstNameOf, playerMeta, openUpdate, markPhotoFailed,
      activeClubProfile, selectClubProfile, clubProfileLabel
    };
  },
  template: `
  <section class="sd-parent-modern sd-dark-region relative min-w-0 max-w-full overflow-x-clip" aria-label="Parent home">
    <div class="relative z-10 space-y-5 lg:space-y-6">
      <!-- Top Bar: Warm Greeting, Philosophy, Multi-Child Switcher & Family Only Badge -->
      <header class="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:justify-between">
        <div class="min-w-0">
          <h1 class="text-xl font-black tracking-tight text-white sm:text-2xl">{{ greetingHeading }}</h1>
          <p class="mt-0.5 text-xs italic text-slate-300 leading-relaxed">"You don't have to be a great athlete to be a great sports parent."</p>
        </div>

        <div class="flex min-w-0 flex-wrap items-center gap-2">
          <!-- Multi-Child Filter (Keyed by permanent athlete_id; 1 pill per athlete across clubs) -->
          <div v-if="athleteCards.length > 1"
            class="sd-chip-bar flex max-w-full items-center gap-1 overflow-x-auto rounded-full p-1"
            role="group" aria-label="Filter by child">
            <button type="button" @click="selectedChildId = 'all'" :aria-pressed="selectedChildId === 'all'"
              :class="selectedChildId === 'all' ? 'sd-chip-active font-bold' : 'sd-chip-idle font-medium'"
              class="flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 text-xs transition-colors">
              <svg class="h-3.5 w-3.5 text-[#8ad66b]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/></svg>
              <span>All Kids ({{ athleteCards.length }})</span>
            </button>
            <button v-for="child in athleteCards" :key="'filter-' + child.selectionKey" type="button"
              @click="selectedChildId = child.selectionKey" :aria-pressed="selectedChildId === child.selectionKey"
              :class="selectedChildId === child.selectionKey ? 'sd-chip-active font-bold' : 'sd-chip-idle font-medium'"
              class="flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors">
              <img v-if="child.photo_url && !failedPhotos[child.selectionKey]" :src="child.photo_url" :alt="child.preferred_name || 'Player'"
                referrerpolicy="no-referrer" @error="markPhotoFailed(child.selectionKey)"
                class="h-5 w-5 rounded-full object-cover object-top border border-white/20">
              <span v-else aria-hidden="true" class="flex h-5 w-5 items-center justify-center rounded-full bg-[#103857] text-[10px] font-bold text-[#8ad66b]">{{ playerInitials(child.preferred_name) }}</span>
              <span>{{ firstNameOf(child.preferred_name) }}</span>
            </button>
          </div>

          <span class="sd-family-pill inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold">
            <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/><path d="m9 12 2 2 4-4"/></svg>
            <span>Family Only</span>
          </span>
        </div>
      </header>

      <!-- Loading & Empty Guardian States -->
      <p v-if="loading" class="sd-glass-card rounded-2xl p-5 text-sm text-slate-300" role="status">
        Loading authorized family profiles…
      </p>
      <div v-else-if="!players.length" class="sd-glass-card rounded-2xl border-dashed p-6 sm:p-7 space-y-3">
        <h2 class="text-lg font-bold text-white">Your player will appear here</h2>
        <p class="max-w-lg text-sm text-slate-300">Your club must verify the guardian link before any player details can be displayed. Ask your coach or club administrator about your invitation.</p>
        <button type="button" @click="$emit('navigate','me')" class="sd-cta-green rounded-xl px-4 py-3 text-sm font-bold transition-colors">Family and account details</button>
      </div>

      <template v-else>
        <!-- Scalable Equal My Players Strip (1 card per permanent athlete_id) -->
        <section aria-label="My Players" :class="playerGridClass" class="grid gap-2.5 sm:gap-4">
          <article v-for="player in visiblePlayers" :key="player.selectionKey"
            class="sd-glass-card rounded-2xl p-3 sm:p-4 backdrop-blur-xl flex flex-col justify-between gap-3">
            <div class="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
              <div class="flex items-center justify-between gap-2 sm:justify-start sm:gap-3 min-w-0">
                <img v-if="player.photo_url && !failedPhotos[player.selectionKey]" :src="player.photo_url"
                  :alt="player.preferred_name || 'Player'" referrerpolicy="no-referrer" @error="markPhotoFailed(player.selectionKey)"
                  class="h-10 w-10 sm:h-11 sm:w-11 rounded-full object-cover object-top border border-[#8ad66b]/40 shrink-0">
                <span v-else aria-hidden="true"
                  class="flex h-10 w-10 sm:h-11 sm:w-11 shrink-0 items-center justify-center rounded-full bg-[#103857] border border-[#8ad66b]/40 text-xs font-extrabold text-[#8ad66b]">
                  {{ playerInitials(player.preferred_name) }}
                </span>

                <!-- Mobile jersey/club pill top-right -->
                <span class="sm:hidden rounded-full bg-[#103857] border border-white/10 px-2 py-0.5 text-[10px] font-bold text-[#8ad66b]">
                  {{ player.clubProfiles.length > 1 ? player.clubProfiles.length + ' clubs' : '#' + (player.jersey || '–') }}
                </span>

                <!-- Desktop name + jersey/clubs + team -->
                <div class="hidden sm:block min-w-0">
                  <div class="flex items-center gap-1.5">
                    <h2 class="text-sm font-bold text-white truncate">{{ player.preferred_name || 'Player' }}</h2>
                    <span class="rounded-full bg-[#103857] px-2 py-0.5 text-[10px] font-bold text-[#8ad66b] shrink-0">
                      {{ player.clubProfiles.length > 1 ? player.clubProfiles.length + ' clubs' : '#' + (player.jersey || '–') }}
                    </span>
                  </div>
                  <p class="mt-0.5 flex items-center gap-1.5 text-xs text-slate-300 truncate">
                    <team-crest v-if="player.team_name" :name="player.team_name" size="xs"></team-crest>
                    <span class="truncate">{{ playerMeta(player) }}</span>
                  </p>
                </div>
              </div>

              <!-- Mobile name + team -->
              <div class="sm:hidden min-w-0">
                <h2 class="text-xs font-bold text-white truncate">{{ player.preferred_name || 'Player' }}</h2>
                <p class="mt-0.5 text-[11px] text-slate-300 truncate">{{ playerMeta(player) }}</p>
              </div>
            </div>

            <!-- Multi-club profile switcher (keeps one permanent athlete card while targeting the selected club record) -->
            <div v-if="player.clubProfiles.length > 1"
              class="flex flex-wrap items-center gap-1.5"
              role="group"
              :aria-label="'Select club profile for ' + (player.preferred_name || 'player')">
              <button v-for="(clubProfile, idx) in player.clubProfiles" :key="clubProfile.id" type="button"
                @click="selectClubProfile(player, clubProfile.id)"
                :aria-pressed="activeClubProfile(player).id === clubProfile.id"
                :class="activeClubProfile(player).id === clubProfile.id ? 'border-[#8ad66b]/45 bg-[#418b31]/25 text-[#8ad66b] font-bold' : 'border-white/15 bg-[#0d2133]/70 text-slate-300 font-medium hover:text-white'"
                class="min-h-8 rounded-full border px-2.5 py-1 text-[11px] transition-colors">
                {{ clubProfileLabel(clubProfile, idx) }}
              </button>
            </div>

            <!-- Action Pills (Real Profile & Videos actions, never fake schedule chips) -->
            <div class="grid grid-cols-2 gap-1.5 pt-0.5">
              <button type="button" @click="$emit('open-profile', activeClubProfile(player))"
                :aria-label="'Open ' + (activeClubProfile(player).preferred_name || player.preferred_name || 'player') + (player.clubProfiles.length > 1 ? ' (' + clubProfileLabel(activeClubProfile(player)) + ')' : '') + ' profile'"
                class="sd-family-pill min-h-9 rounded-xl px-2.5 py-1.5 text-[11px] sm:text-xs font-bold transition-colors hover:bg-[#418b31]/30">
                Profile
              </button>
              <button type="button" @click="$emit('open-video', activeClubProfile(player))"
                :aria-label="'Open private videos for ' + (activeClubProfile(player).preferred_name || player.preferred_name || 'this player') + (player.clubProfiles.length > 1 ? ' (' + clubProfileLabel(activeClubProfile(player)) + ')' : '')"
                class="sd-cta-ghost min-h-9 rounded-xl px-2.5 py-1.5 text-[11px] sm:text-xs font-semibold transition-colors">
                Videos
              </button>
            </div>
          </article>
        </section>

        <!-- Mobile Quick Submissions Row (matches Stitch mobile position above Recent Updates) -->
        <section class="grid grid-cols-2 gap-2.5 lg:hidden" aria-label="Quick submissions">
          <button type="button" @click="$emit('navigate', 'videos')"
            class="sd-cta-green flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-bold shadow-md shadow-[#286c29]/30 transition-colors">
            <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>
            <span class="flex flex-col leading-tight text-left">
              <span>Submit Video</span>
              <span class="text-[10px] font-medium text-white/80">Videos tab →</span>
            </span>
          </button>
          <button type="button" @click="$emit('navigate', 'stats')"
            class="sd-cta-ghost flex min-h-12 items-center justify-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold transition-colors">
            <svg class="h-4 w-4 shrink-0 text-[#8ad66b]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-8M22 20v-4"/></svg>
            <span class="flex flex-col leading-tight text-left">
              <span>Log Metrics</span>
              <span class="text-[10px] font-medium text-slate-300">Stats tab →</span>
            </span>
          </button>
        </section>

        <!-- 2-Column Desktop Dashboard Grid -->
        <div class="grid gap-5 lg:grid-cols-12 lg:gap-6 items-start">
          <!-- Left Column (7 cols): Live Recent Updates + Practice & Game Calendar (Not Set Up) -->
          <div class="min-w-0 space-y-5 lg:col-span-7">
            <!-- Recent Updates (Real newest stats/metrics or videos uploaded to player profile) -->
            <section class="sd-glass-card rounded-2xl p-4 sm:p-5 backdrop-blur-xl space-y-3.5" aria-label="Recent updates">
              <div class="flex items-center justify-between gap-2">
                <div>
                  <h2 class="text-sm sm:text-base font-bold text-white">Recent Updates</h2>
                  <p class="text-[11px] text-slate-400">Newest stats, metrics, and videos uploaded to your player profiles.</p>
                </div>
                <button type="button" @click="$emit('navigate', 'stats')" class="shrink-0 text-xs font-semibold text-[#8ad66b] hover:underline">
                  All stats
                </button>
              </div>

              <p v-if="recentUpdatesLoading && !filteredUpdates.length" class="sd-glass-inset rounded-xl p-3.5 text-xs text-slate-300" role="status">
                Checking latest stats and videos…
              </p>

              <div v-else-if="!filteredUpdates.length" class="sd-glass-inset rounded-xl p-4 text-xs text-slate-300 space-y-2">
                <p class="font-semibold text-white">No recent stats or videos yet</p>
                <p class="text-slate-400 leading-relaxed">When a coach records new metrics or a training video is uploaded to {{ childNamesSummary }}'s profile, the newest updates will appear here automatically.</p>
              </div>

              <div v-else class="space-y-2.5">
                <button v-for="item in filteredUpdates" :key="item.id" type="button" @click="openUpdate(item)"
                  class="sd-glass-inset flex w-full items-center gap-3.5 rounded-xl p-3 text-left transition-colors hover:border-[#8ad66b]/40">
                  <span v-if="item.kind === 'video'" aria-hidden="true"
                    class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#103857] border border-[#8ad66b]/30 text-[#8ad66b]">
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="6 4 20 12 6 20 6 4"/></svg>
                  </span>
                  <span v-else aria-hidden="true"
                    class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#418b31]/20 border border-[#8ad66b]/25 text-[#8ad66b]">
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>
                  </span>
                  <span class="min-w-0 flex-1">
                    <span class="block text-xs font-semibold text-[#8ad66b]">{{ item.label }}</span>
                    <span class="mt-0.5 block truncate text-sm font-bold text-white">{{ item.title }}</span>
                    <span class="mt-0.5 block truncate text-xs text-slate-400">{{ item.subtitle }}</span>
                  </span>
                  <span aria-hidden="true" class="shrink-0 text-slate-400">›</span>
                </button>
              </div>
            </section>

            <!-- Practice & Game Calendar (Honest Not Set Up State per User Spec) -->
            <section class="sd-glass-card rounded-2xl p-4 sm:p-5 backdrop-blur-xl space-y-3" aria-label="Practice and game calendar">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm sm:text-base font-bold text-white">Practice &amp; Game Calendar</h2>
                <span class="rounded-full border border-white/15 bg-white/5 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-300">
                  Not Set Up
                </span>
              </div>
              <div class="sd-glass-inset flex items-start gap-3.5 rounded-xl p-3.5">
                <span aria-hidden="true" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#103857] border border-white/10 text-[#8ad66b]">
                  <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="18" rx="2"/><path d="M16 2v4M8 2v4M3 10h18"/></svg>
                </span>
                <div class="min-w-0">
                  <p class="text-sm font-semibold text-white">Schedule not yet connected</p>
                  <p class="mt-0.5 text-xs leading-relaxed text-slate-400">Team practice and game calendars have not been set up yet. Upcoming sessions and game times will appear here once enabled by your club.</p>
                </div>
              </div>
            </section>
          </div>

          <!-- Right Column (5 cols): Quick Submissions (Desktop), AI Coach Preview, Team Clubhouse, Family & Privacy -->
          <div class="min-w-0 space-y-5 lg:col-span-5">
            <!-- Desktop Quick Submissions -->
            <section class="sd-glass-card hidden lg:block rounded-2xl p-5 backdrop-blur-xl space-y-3.5" aria-label="Quick submissions">
              <h2 class="text-base font-bold text-white">Quick Submissions</h2>
              <div class="grid grid-cols-2 gap-3">
                <button type="button" @click="$emit('navigate', 'videos')"
                  class="sd-cta-green flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-bold shadow-md shadow-[#286c29]/30 transition-colors">
                  <svg class="h-4 w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m22 8-6 4 6 4V8Z"/><rect x="2" y="6" width="14" height="12" rx="2"/></svg>
                  <span class="flex flex-col leading-tight text-left">
                    <span>Submit Video</span>
                    <span class="text-[10px] font-medium text-white/80">Videos tab →</span>
                  </span>
                </button>
                <button type="button" @click="$emit('navigate', 'stats')"
                  class="sd-cta-ghost flex min-h-12 items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-sm font-semibold transition-colors">
                  <svg class="h-4 w-4 shrink-0 text-[#8ad66b]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 20V10M10 20V4M16 20v-8M22 20v-4"/></svg>
                  <span class="flex flex-col leading-tight text-left">
                    <span>Log Metrics</span>
                    <span class="text-[10px] font-medium text-slate-300">Stats tab →</span>
                  </span>
                </button>
              </div>
            </section>

            <!-- Future Feature: AI Coach Insights (Not Available Yet per User Spec) -->
            <section class="sd-dashed-preview rounded-2xl p-4 sm:p-5 space-y-2" aria-label="Future AI Coach Preview">
              <div class="flex items-center justify-between gap-2">
                <div class="flex items-center gap-2">
                  <svg class="h-4 w-4 text-[#8ad66b]" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"/></svg>
                  <h2 class="text-xs font-bold uppercase tracking-wider text-white">AI Coach Insights</h2>
                </div>
                <span class="sd-family-pill rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider">Coming Soon</span>
              </div>
              <p class="text-xs leading-relaxed text-slate-300">
                Not available yet. Personalized practice drills and development tips for {{ childNamesSummary }} based on weekly clips and stats are coming soon.
              </p>
            </section>

            <!-- Team Clubhouse (Approved Shared Videos Shortcut) -->
            <section class="sd-glass-card rounded-2xl p-4 sm:p-5 backdrop-blur-xl space-y-3" aria-label="Team Clubhouse">
              <div class="flex items-center justify-between gap-2">
                <h2 class="text-sm sm:text-base font-bold text-white">Team Clubhouse</h2>
                <span class="text-xs font-medium text-slate-300">Approved only</span>
              </div>
              <button type="button" @click="$emit('navigate', 'videos')"
                class="sd-glass-inset flex w-full items-center justify-between gap-3 rounded-xl p-3.5 text-left transition-colors hover:border-[#8ad66b]/40">
                <div class="flex min-w-0 items-center gap-3">
                  <span aria-hidden="true" class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#418b31]/20 border border-[#8ad66b]/25 text-[#8ad66b]">
                    <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/></svg>
                  </span>
                  <div class="min-w-0">
                    <span class="block text-[10px] font-bold uppercase tracking-wider text-[#8ad66b]">Team Shared Videos</span>
                    <span class="mt-0.5 block truncate text-xs font-bold text-white">View approved team clips</span>
                    <span class="mt-0.5 block truncate text-[11px] text-slate-400">Visible only to authorized team families</span>
                  </div>
                </div>
                <span aria-hidden="true" class="shrink-0 text-slate-400">›</span>
              </button>
            </section>

            <!-- Family Management, Privacy & Consent -->
            <section class="sd-glass-inset rounded-2xl p-4 flex items-center justify-between gap-3" aria-label="Family privacy and consent">
              <div class="min-w-0">
                <p class="text-xs font-bold text-white">Family, Privacy &amp; Consent</p>
                <p class="mt-0.5 text-[11px] text-slate-300">Private by default · {{ athleteCards.length }} {{ athleteCards.length === 1 ? 'child' : 'children' }} linked</p>
              </div>
              <div class="flex shrink-0 items-center gap-1.5">
                <button v-if="athleteV1Enabled" type="button" @click="$emit('open-history')"
                  class="sd-family-pill shrink-0 rounded-xl px-3 py-2 text-xs font-bold transition-colors">
                  History
                </button>
                <button type="button" @click="$emit('navigate', 'me')"
                  class="sd-cta-ghost shrink-0 rounded-xl px-3.5 py-2 text-xs font-semibold transition-colors">
                  Manage
                </button>
              </div>
            </section>
          </div>
        </div>
      </template>
    </div>
  </section>
  `
};
