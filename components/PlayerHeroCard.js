// SDL-UX-005: Shared athlete identity card. Presentation only.
// Existing player-projection and caller's permissions determine displayed fields.
import { TeamCrest } from './TeamCrest.js';
export const PlayerHeroCard = {
  name: 'PlayerHeroCard',
  components: { TeamCrest },
  props: {
    player: { type: Object, required: true },
    variant: { type: String, default: 'compact' },
    isCoach: { type: Boolean, default: false },
    canEditPhoto: { type: Boolean, default: false },
    t: { type: Function, default: null },
    failedImgs: { type: Object, default: () => ({}) },
    formatImgUrl: { type: Function, default: null },
    markImgFailed: { type: Function, default: null },
    getPlayerDisplayName: { type: Function, default: null },
    formatLegalName: { type: Function, default: null },
    calculateAge: { type: Function, default: null },
    splitPositions: { type: Function, default: null },
    getLatestMetric: { type: Function, default: null },
    formatHeightWeight: { type: Function, default: null },
    calculateJumpRatio: { type: Function, default: null },
    getJumpRatioColor: { type: Function, default: null }
  },
  emits: ['edit-photo'],
  setup(props) {
    // Never pass function-valued default factories as Vue prop defaults.
    // Render-safe wrappers preserve legacy helpers when supplied and keep
    // compact/mock cards functional without exposing additional player data.
    const call = (name, fallback) => (...args) => (
      typeof props[name] === 'function' ? props[name](...args) : fallback(...args)
    );
    return {
      t: call('t', key => key),
      formatImgUrl: call('formatImgUrl', value => value),
      markImgFailed: call('markImgFailed', () => {}),
      getPlayerDisplayName: call('getPlayerDisplayName', player => player?.preferred_name || 'Player'),
      formatLegalName: call('formatLegalName', () => ''),
      calculateAge: call('calculateAge', () => null),
      splitPositions: call('splitPositions', value => value ? String(value).split(/[,/]/).map(x => x.trim()).filter(Boolean) : []),
      getLatestMetric: call('getLatestMetric', () => null),
      formatHeightWeight: call('formatHeightWeight', () => 'Not recorded'),
      calculateJumpRatio: call('calculateJumpRatio', () => null),
      getJumpRatioColor: call('getJumpRatioColor', () => '')
    };
  },
  template: `
    <div v-if="variant === 'profile'"
      class="sd-dark-region sd-navy-hero print-card sdl-panel relative isolate overflow-hidden p-4 sm:p-5"
      aria-label="Player identity and measurements">
      <div class="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div class="flex min-w-0 items-start gap-4 sm:gap-5">
          <div class="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-2xl border-2 border-white/25 bg-blue-950 text-2xl font-black text-cyan-200 shadow-lg sm:h-24 sm:w-24">
            <img v-if="player.photo_url && !failedImgs[player.id]" :src="formatImgUrl(player.photo_url)"
              :alt="getPlayerDisplayName(player)" class="h-full w-full object-cover object-top" referrerpolicy="no-referrer"
              @error="markImgFailed(player.id)">
            <span v-else>#{{ player.jersey ?? '–' }}</span>
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-2">
              <span v-if="player.team_name" class="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold text-white">
                <team-crest :name="player.team_name" size="xs"></team-crest>
                <span>{{ player.team_name }}</span>
              </span>
              <p v-else class="text-xs font-bold uppercase tracking-widest text-cyan-300">Athlete profile</p>
            </div>
            <div class="mt-2 flex flex-wrap items-center gap-2">
              <span class="rounded-lg border border-white/20 bg-slate-900/50 px-2 py-0.5 font-mono text-xs font-bold text-white">#{{ player.jersey ?? '–' }}</span>
              <span v-for="pos in splitPositions(player.position)" :key="pos"
                class="rounded-lg border border-sky-400/30 bg-blue-900/60 px-2 py-0.5 text-xs font-semibold text-sky-100">{{ pos }}</span>
              <span v-if="Number(getLatestMetric(player.id, 'exit_velo')) >= 60"
                class="rounded-lg border border-amber-400/50 bg-amber-400/20 px-2 py-0.5 text-xs font-bold text-amber-200">🏅 60+ km/h Club</span>
            </div>
            <h2 class="mt-2 break-words text-2xl font-black tracking-tight text-white sm:text-3xl">{{ getPlayerDisplayName(player) }}</h2>
            <p class="mt-1.5 text-sm font-medium text-slate-200">{{ t('throws') }}: {{ player.throws || '–' }} <span class="text-slate-500">·</span> {{ t('bats') }}: {{ player.bats || '–' }}</p>
            <p v-if="isCoach" class="mt-1.5 break-words text-xs text-slate-300">
              {{ t('officialName') }}: <span class="text-white">{{ formatLegalName(player) }}</span>
              <span v-if="player.hkll_reg_no"> · HKLL: <span class="text-cyan-200">{{ player.hkll_reg_no }}</span></span>
              <span v-if="player.dob"> · {{ t('dob') }}: {{ player.dob }} ({{ calculateAge(player.dob) }})</span>
            </p>
          </div>
        </div>
        <div class="w-full min-w-0 space-y-2 border-t border-white/15 pt-3 lg:w-52 lg:shrink-0 lg:border-l lg:border-t-0 lg:pl-4 lg:pt-0">
          <p class="text-xs font-bold uppercase tracking-wider text-sky-300">Growth &amp; equipment</p>
          <p class="break-words text-sm font-semibold text-white">{{ formatHeightWeight(player.id) }}</p>
          <p v-if="calculateJumpRatio(player.id)" class="text-sm font-semibold" :class="getJumpRatioColor(calculateJumpRatio(player.id))">
            {{ t('jumpRatioLabel') }}: {{ calculateJumpRatio(player.id) }}x
          </p>
          <div class="border-t border-white/15 pt-2 text-sm text-slate-200">
            <span class="text-slate-300">{{ t('batSpec') }}:</span> {{ player.bat_spec || t('notSpecified') }}
          </div>
        </div>
      </div>
    </div>

    <div v-else class="sd-dark-region sd-navy-hero relative isolate overflow-hidden" :class="player.photo_url && !failedImgs[player.id] ? 'min-h-[196px] sm:min-h-[224px]' : 'p-5'" aria-label="Player card">
      <template v-if="player.photo_url && !failedImgs[player.id]">
        <img :src="formatImgUrl(player.photo_url)" alt="" referrerpolicy="no-referrer" @error="markImgFailed(player.id)"
          class="absolute inset-0 h-full w-full object-cover object-top">
        <div class="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#073456] via-[#073456]/45 to-transparent" aria-hidden="true"></div>
        <div class="relative flex min-h-[inherit] flex-col justify-between p-4">
          <div class="flex items-center justify-between gap-2">
            <span v-if="player.team_name" class="inline-flex items-center gap-1.5 rounded-full bg-white/90 px-2.5 py-1 text-xs font-black text-[#073456] shadow">
              <team-crest :name="player.team_name" size="xs"></team-crest>
              <span class="truncate">{{ player.team_name }}</span>
            </span>
            <span v-else class="rounded-full bg-[#073456]/80 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-sky-200">Player profile</span>
            <span class="rounded-xl bg-[#073456]/85 px-2.5 py-1 font-mono text-sm font-black text-white shadow">#{{ player.jersey || '–' }}</span>
          </div>
          <div class="pt-10">
            <h3 class="truncate text-2xl font-black tracking-tight text-white drop-shadow-sm">{{ player.preferred_name || 'Player' }}</h3>
            <p class="mt-0.5 text-sm font-medium text-slate-100">{{ player.position || 'Athlete' }} · Bats {{ player.bats || '–' }} / Throws {{ player.throws || '–' }}</p>
          </div>
        </div>
      </template>
      <div v-else class="flex min-w-0 items-center gap-4">
        <div class="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border border-white/25 bg-white/10 font-mono text-2xl font-black text-white shadow-inner" aria-hidden="true">
          #{{ player.jersey || '–' }}
        </div>
        <div class="min-w-0 flex-1">
          <div v-if="player.team_name" class="mb-1 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-sky-200">
            <team-crest :name="player.team_name" size="xs"></team-crest>
            <span class="truncate">{{ player.team_name }}</span>
          </div>
          <p v-else class="text-xs font-bold uppercase tracking-widest text-sky-300">Player profile</p>
          <h3 class="truncate text-2xl font-black text-white">{{ player.preferred_name || 'Player' }}</h3>
          <p class="mt-0.5 text-sm text-slate-200">{{ player.position || 'Position pending' }} · B {{ player.bats || '–' }} / T {{ player.throws || '–' }}</p>
        </div>
      </div>
    </div>
  `
};
