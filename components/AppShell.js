// SDL-UX-002: Shared responsive chrome. UI routing does not grant permissions.
const DESTINATIONS = Object.freeze([
  { id: 'home', text: 'Home' },
  { id: 'team', text: 'Team' },
  { id: 'stats', text: 'Stats' },
  { id: 'videos', text: 'Videos' },
  { id: 'me', text: 'Me' }
]);
// SVG icon paths are static source, not content returned by athlete records.
const AppNavIcon = {
  name:'AppNavIcon',
  props:{name:{type:String,required:true}},
  template:`
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
      stroke-linecap="round" stroke-linejoin="round" class="h-6 w-6 shrink-0"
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
  components:{ AppNavIcon },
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
      ...(props.canCoach ? [{id:'coach',label:'Coach'}] : []),
      ...(props.canFamily ? [{id:'family',label:'Family'}] : [])
    ]);
    const stadiumChrome = Vue.computed(() => props.mode === 'family' && props.activeTab === 'home');
    return { destinations: DESTINATIONS, displayOptions, stadiumChrome };
  },
  template: `
    <div class="sdl-shell min-h-screen text-slate-100 md:flex md:gap-5">
      <aside class="sd-chrome sd-sidebar hidden md:sticky md:top-4 md:z-30 md:flex md:h-[calc(100vh-2rem)] md:max-h-[calc(100dvh-2rem)] md:w-48 lg:w-56 md:shrink-0 md:self-start md:flex-col md:overflow-y-auto md:overscroll-contain md:rounded-2xl md:border md:border-slate-700/70 md:bg-slate-950/95 md:p-4 no-print" aria-label="App navigation">
        <div class="sd-chrome-divider flex items-center border-b border-slate-700/70 px-1 pb-5 pt-2">
          <img v-if="stadiumChrome" src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-brand-sidebar sd-wordmark">
          <picture v-else class="sd-brand-sidebar"><source media="(prefers-color-scheme: dark)" srcset="./assets/brand/horizontal-dark.svg"><img src="./assets/brand/horizontal-light.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark"></picture>
        </div>
        <div v-if="displayOptions.length > 1" class="mt-5 px-1" role="group" aria-label="Switch workspace">
          <p class="mb-2 px-2 text-xs font-semibold uppercase tracking-widest text-slate-500">Workspaces ({{ displayOptions.length }})</p>
          <div class="flex flex-wrap gap-1.5">
            <button v-for="option in displayOptions" :key="option.id" type="button"
              @click="$emit('mode-change', option.id)" :aria-pressed="mode === option.id"
              :class="mode === option.id ? 'border-emerald-500/50 bg-emerald-950/40 text-emerald-300' : 'border-slate-700 text-slate-300 hover:bg-slate-800'"
              class="rounded-lg border px-2.5 py-1.5 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
              {{ option.label }}
            </button>
          </div>
        </div>
        <p class="mb-3 mt-6 px-3 text-xs font-semibold uppercase tracking-widest text-slate-500">Workspace</p>
        <nav class="space-y-2" aria-label="Primary navigation">
          <button v-for="item in destinations" :key="item.id" type="button"
            @click="$emit('navigate',item.id)" :aria-current="activeTab === item.id ? 'page' : undefined"
            :class="activeTab === item.id ? 'border-blue-400/40 bg-blue-600 text-white shadow-lg shadow-blue-950/50' : 'border-transparent text-slate-300 hover:bg-slate-800 hover:text-white'"
            class="flex w-full items-center gap-3 rounded-xl border px-4 py-3 text-left text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
            <app-nav-icon :name="item.id"></app-nav-icon>{{ item.text }}
          </button>
        </nav>
        <div class="mt-auto space-y-3 border-t border-slate-800 px-2 pt-5">
          <p class="truncate text-xs text-slate-400" :title="accountEmail">{{ accountEmail }}</p>
          <p class="text-xs font-semibold text-emerald-300">{{ displayOptions.find(option=>option.id===mode)?.label || 'Limited access' }} workspace</p>
          <button type="button" @click="$emit('sign-out')" :disabled="signOutBusy"
            class="w-full rounded-lg border border-slate-700 px-3 py-3 text-left text-sm font-semibold text-slate-300 hover:border-slate-500 disabled:opacity-50">Sign out</button>
        </div>
      </aside>

      <div class="min-w-0 flex-1 pb-24 md:pb-5">
        <header class="sd-chrome sd-header mb-4 flex items-center justify-between gap-3 rounded-xl border border-slate-700/70 bg-slate-950/80 px-3 py-2.5 sm:px-4 no-print">
          <div class="flex min-w-0 flex-1 items-center">
            <div class="min-w-0 w-full">
              <img v-if="stadiumChrome" src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary" width="535" height="120" class="sd-brand-header sd-wordmark md:hidden">
              <picture v-else class="sd-brand-header md:hidden"><source media="(prefers-color-scheme: dark)" srcset="./assets/brand/horizontal-dark.svg"><img src="./assets/brand/horizontal-light.svg" alt="Sideline Diary" width="535" height="120" class="sd-wordmark"></picture>
              <p class="text-xs font-medium text-slate-400 md:text-sm">{{ displayOptions.find(option=>option.id===mode)?.label || 'My account' }} · <span class="font-semibold text-white md:text-inherit sd-header-title">{{ destinations.find(item=>item.id===activeTab)?.text || 'Home' }}</span></p>
            </div>
          </div>
          <div class="flex shrink-0 items-center gap-2">
            <label v-if="displayOptions.length > 1" class="flex items-center gap-1.5 text-xs text-slate-300">
              <span class="sr-only">Workspace mode</span>
              <span aria-hidden="true" class="hidden text-[11px] font-semibold text-slate-400 sm:inline">Role</span>
              <select :value="mode" @change="$emit('mode-change',$event.target.value)"
                class="sd-workspace-select min-h-11 max-w-40 rounded-lg border border-slate-600 bg-slate-900 px-2.5 py-2 text-xs font-semibold text-white">
                <option v-for="option in displayOptions" :key="option.id" :value="option.id">{{ option.label }}</option>
              </select>
            </label>
            <span v-else class="rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2.5 py-1.5 text-xs font-semibold text-emerald-300">{{ displayOptions[0]?.label || 'MEMBER' }}</span>
          </div>
        </header>

        <main id="sdl-workspace-content" class="sdl-content sd-content min-w-0" :data-sd-tab="activeTab" tabindex="-1">
          <slot></slot>
        </main>
      </div>

      <nav aria-label="Mobile primary navigation"
        class="sd-chrome sd-bottom-nav fixed bottom-0 left-0 right-0 z-40 grid grid-cols-5 border-t border-slate-700 bg-slate-950/95 pb-[env(safe-area-inset-bottom)] shadow-2xl backdrop-blur-lg md:hidden no-print">
        <button v-for="item in destinations" :key="item.id" type="button" @click="$emit('navigate',item.id)"
          :aria-current="activeTab===item.id ? 'page' : undefined"
          :class="activeTab===item.id ? 'bg-blue-950/70 text-cyan-200' : 'text-slate-400'"
          class="flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-2 text-xs font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300">
          <app-nav-icon :name="item.id"></app-nav-icon><span>{{ item.text }}</span>
        </button>
      </nav>
    </div>
  `
};
