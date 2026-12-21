// SDL-UX-002 / Batch 1 Stitch Modern: Shared responsive chrome. UI routing does not grant permissions.
const DESTINATIONS = Object.freeze([
  { id: 'home', text: 'Home' },
  { id: 'team', text: 'Team' },
  { id: 'stats', text: 'Stats' },
  { id: 'videos', text: 'Videos' },
  { id: 'me', text: 'Me' }
]);

function accountInitials(email, roleLabel) {
  const local = String(email || '').trim().split('@')[0] || '';
  const parts = local.split(/[._+-]+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1 && parts[0].length >= 2) return parts[0].slice(0, 2).toUpperCase();
  const r = String(roleLabel || 'SD').trim().split(/\s+/).filter(Boolean);
  return r.length >= 2 ? (r[0][0] + r[1][0]).toUpperCase() : (r[0] || 'SD').slice(0, 2).toUpperCase();
}

// SVG icon paths are static source, not content returned by athlete records.
const AppNavIcon = {
  name: 'AppNavIcon',
  props: { name: { type: String, required: true } },
  template: `
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" class="h-5 w-5 shrink-0"
      aria-hidden="true" focusable="false">
      <template v-if="name==='home'"><path d="m3 10 9-7 9 7v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V10Z"/><path d="M9 21v-8h6v8"/></template>
      <template v-else-if="name==='team'"><path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75"/></template>
      <template v-else-if="name==='stats'"><path d="M4 20V10M10 20V4M16 20v-8M22 20v-4"/></template>
      <template v-else-if="name==='videos'"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m10 9 5 3-5 3V9Z"/></template>
      <template v-else-if="name==='me'"><circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/></template>
    </svg>
  `
};

export const AppShell = {
  name: 'AppShell',
  components: { AppNavIcon },
  props: {
    activeTab: { type: String, required: true },
    mode: { type: String, required: true },
    canCoach: { type: Boolean, default: false },
    canFamily: { type: Boolean, default: false },
    workspaceOptions: { type: Array, default: null },
    accountEmail: { type: String, default: '' },
    signOutBusy: { type: Boolean, default: false }
  },
  emits: ['navigate', 'mode-change', 'sign-out'],
  setup(props) {
    // The separate synthetic design preview still supplies the original props.
    // The authenticated application always passes its verified workspace list.
    const displayOptions = Vue.computed(() => props.workspaceOptions ?? [
      ...(props.canCoach ? [{ id: 'coach', label: 'Coach' }] : []),
      ...(props.canFamily ? [{ id: 'family', label: 'Family' }] : [])
    ]);
    const activeWorkspaceLabel = Vue.computed(() =>
      displayOptions.value.find(option => option.id === props.mode)?.label || 'My account'
    );
    const activeTabLabel = Vue.computed(() =>
      DESTINATIONS.find(item => item.id === props.activeTab)?.text || 'Home'
    );
    const avatarInitials = Vue.computed(() =>
      accountInitials(props.accountEmail, activeWorkspaceLabel.value)
    );
    return {
      destinations: DESTINATIONS,
      displayOptions,
      activeWorkspaceLabel,
      activeTabLabel,
      avatarInitials
    };
  },
  template: `
    <div class="sdl-shell sd-shell-modern sd-dark-region relative min-h-screen text-slate-100 md:flex md:gap-5">
      <div class="sd-ambient-layer no-print" aria-hidden="true">
        <div class="sd-ambient-glow-1"></div>
        <div class="sd-ambient-glow-2"></div>
        <div class="sd-ambient-glow-3"></div>
      </div>

      <aside class="sd-chrome sd-sidebar relative z-20 hidden md:sticky md:top-4 md:z-30 md:flex md:h-[calc(100vh-2rem)] md:max-h-[calc(100dvh-2rem)] md:w-52 lg:w-60 md:shrink-0 md:self-start md:flex-col md:overflow-y-auto md:overscroll-contain md:rounded-2xl md:border md:border-white/10 md:bg-[#071624]/85 md:p-5 md:backdrop-blur-xl no-print" aria-label="App navigation">
        <div class="sd-chrome-divider flex items-center border-b border-white/10 px-1 pb-5 pt-1">
          <img src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-brand-sidebar sd-wordmark">
        </div>

        <div v-if="displayOptions.length > 1" class="mt-5 px-0.5" role="group" aria-label="Switch workspace">
          <p class="mb-2 px-2 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Workspaces ({{ displayOptions.length }})</p>
          <div class="flex flex-wrap gap-1.5 rounded-xl border border-white/10 bg-[#0d2133]/65 p-1.5">
            <button v-for="option in displayOptions" :key="option.id" type="button"
              @click="$emit('mode-change', option.id)" :aria-pressed="mode === option.id"
              :class="mode === option.id ? 'border-[#8ad66b]/35 bg-[#418b31]/25 text-[#8ad66b] font-bold' : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white font-medium'"
              class="rounded-lg border px-2.5 py-1.5 text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ad66b]">
              {{ option.label }}
            </button>
          </div>
        </div>

        <p class="mb-2.5 mt-6 px-3 text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Workspace</p>
        <nav class="space-y-1.5" aria-label="Primary navigation">
          <button v-for="item in destinations" :key="item.id" type="button"
            @click="$emit('navigate', item.id)" :aria-current="activeTab === item.id ? 'page' : undefined"
            :class="activeTab === item.id ? 'border-[#8ad66b]/25 bg-[#418b31]/20 text-[#8ad66b] font-bold' : 'border-transparent text-slate-300 hover:bg-white/5 hover:text-white font-medium'"
            class="flex w-full items-center gap-3 rounded-xl border px-3.5 py-2.5 text-left text-sm transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ad66b]">
            <app-nav-icon :name="item.id"></app-nav-icon><span>{{ item.text }}</span>
          </button>
        </nav>

        <div class="mt-auto space-y-2.5 border-t border-white/10 pt-4">
          <div class="flex items-center gap-2.5 rounded-xl border border-white/10 bg-[#0d2133]/75 p-2.5">
            <span aria-hidden="true" class="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#8ad66b]/30 bg-[#418b31]/20 text-[11px] font-extrabold text-[#8ad66b]">
              {{ avatarInitials }}
            </span>
            <div class="min-w-0 flex-1">
              <p class="truncate text-xs font-bold text-white">{{ activeWorkspaceLabel }} workspace</p>
              <p class="truncate text-[11px] text-slate-400" :title="accountEmail">{{ accountEmail || 'Signed in' }}</p>
            </div>
          </div>
          <button type="button" @click="$emit('sign-out')" :disabled="signOutBusy"
            class="sd-signout-btn w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-left text-xs font-semibold text-slate-200 transition-colors hover:bg-white/10 hover:text-white disabled:opacity-50">
            Sign out
          </button>
        </div>
      </aside>

      <div class="relative z-10 min-w-0 flex-1 pb-24 md:pb-6">
        <header class="sd-chrome sd-header mb-4 flex items-center justify-between gap-3 rounded-2xl border border-white/10 bg-[#071624]/78 px-3.5 py-2.5 backdrop-blur-xl sm:px-4 no-print">
          <div class="flex min-w-0 flex-1 items-center">
            <div class="min-w-0 w-full">
              <img src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-brand-header sd-wordmark md:hidden">
              <p class="text-xs font-medium text-slate-400 md:text-sm">{{ activeWorkspaceLabel }} · <span class="sd-header-title font-semibold text-white md:text-inherit">{{ activeTabLabel }}</span></p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <label v-if="displayOptions.length > 1" class="flex items-center gap-1.5 text-xs text-slate-300">
              <span class="sr-only">Workspace mode</span>
              <span aria-hidden="true" class="hidden text-[11px] font-semibold text-slate-400 sm:inline">Role</span>
              <select :value="mode" @change="$emit('mode-change', $event.target.value)"
                class="sd-workspace-select min-h-10 max-w-44 rounded-xl border border-white/15 bg-[#0d2133]/90 px-3 py-1.5 text-xs font-semibold text-white">
                <option v-for="option in displayOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
              </select>
            </label>
            <span v-else class="rounded-full border border-[#8ad66b]/30 bg-[#418b31]/18 px-3 py-1 text-xs font-bold text-[#8ad66b]">{{ displayOptions[0]?.label || 'Member' }}</span>
          </div>
        </header>

        <main id="sdl-workspace-content" class="sdl-content sd-content min-w-0" :data-sd-tab="activeTab" tabindex="-1">
          <slot></slot>
        </main>
      </div>

      <nav aria-label="Mobile primary navigation"
        class="sd-chrome sd-bottom-nav fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-white/10 bg-[#071624]/95 pb-[env(safe-area-inset-bottom)] shadow-2xl backdrop-blur-xl md:hidden no-print">
        <button v-for="item in destinations" :key="item.id" type="button" @click="$emit('navigate', item.id)"
          :aria-current="activeTab===item.id ? 'page' : undefined"
          :class="activeTab===item.id ? 'bg-[#418b31]/14 text-[#8ad66b] font-bold' : 'text-slate-400 hover:text-white font-medium'"
          class="flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-[#8ad66b]">
          <app-nav-icon :name="item.id"></app-nav-icon><span>{{ item.text }}</span>
        </button>
      </nav>
    </div>
  `
};
