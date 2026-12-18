// SDL-UX-009: Live, read-only charts from server-authorized player history.
// No invented norms, threshold assessments, or direct Supabase calls.
export const AuthorizedStatsBoard = {
  name:'AuthorizedStatsBoard',
  emits:['open-profile'],
  props:{controller:{type:Object,required:true},contextOnly:Boolean,resultsOnly:Boolean},
  setup(props){
    const metrics=Object.freeze([
      {key:'height_cm',name:'Height',unit:'cm',dec:1,color:'#38bdf8'},
      {key:'weight_kg',name:'Weight',unit:'kg',dec:1,color:'#34d399'},
      {key:'throwing_velo',name:'Throwing velocity',unit:'km/h',dec:1,color:'#60a5fa'},
      {key:'exit_velo',name:'Batting exit velocity',unit:'km/h',dec:1,color:'#a78bfa'},
      {key:'sprint_time',name:'18.29 m sprint',unit:'s',dec:2,color:'#fbbf24'},
      {key:'broad_jump',name:'Standing broad jump',unit:'cm',dec:1,color:'#fb7185'}
    ]);
    const available=(rows,key)=>rows.filter(r=>r[key]!==null&&Number.isFinite(Number(r[key])));
    const first=(rows,m)=>available(rows,m.key)[0]||null;
    const last=(rows,m)=>available(rows,m.key).at(-1)||null;
    const value=(row,m)=>row ? Number(row[m.key]).toFixed(m.dec)+' '+m.unit:'Not recorded';
    const delta=(rows,m)=>{
      const a=first(rows,m),b=last(rows,m);
      if(!a||!b||a===b)return 'No comparison';
      const v=Number(b[m.key])-Number(a[m.key]);
      return (v>0?'+':'')+v.toFixed(m.dec)+' '+m.unit;
    };
    const points=(rows,m)=>{
      const present=available(rows,m.key);
      if(present.length<2)return '';
      const vals=present.map(r=>Number(r[m.key]));
      const lo=Math.min(...vals),hi=Math.max(...vals),range=Math.max(hi-lo,0.1);
      return present.map((r,i)=>[
        (8+i*224/(present.length-1)).toFixed(1),
        (65-((Number(r[m.key])-lo)/range)*53).toFixed(1)
      ].join(',')).join(' ');
    };
    const lastPoint=(rows,m)=>{
      const present=available(rows,m.key);
      if(present.length<2)return null;
      const vals=present.map(r=>Number(r[m.key]));
      const lo=Math.min(...vals),hi=Math.max(...vals),range=Math.max(hi-lo,0.1);
      const v=vals.at(-1);
      return {x:'232.0',y:(65-((v-lo)/range)*53).toFixed(1)};
    };
    const recordedMetrics = Vue.computed(() => metrics.filter(metric => last(props.controller.sessions.value, metric)));
    return {...props.controller,recordedMetrics,first,last,value,delta,points,lastPoint};
  },
  template:`
    <section :class="contextOnly ? 'space-y-3' : 'space-y-4 border-t border-slate-700 pt-4'"
      aria-label="Live authorized player growth statistics">
      <div v-if="!contextOnly" class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="sdl-section-title text-white">Player development</h2>
        <button type="button" @click="selectedId && select(selectedId)" :disabled="busy || !selectedId"
          class="sdl-secondary px-3 py-1.5 text-xs font-semibold disabled:opacity-50">
          Refresh trends
        </button>
      </div>
      <div v-if="!resultsOnly" class="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <label class="block min-w-0 flex-1 max-w-md text-xs font-semibold sdl-muted">
          Choose player
          <select :value="selectedId" @change="select($event.target.value)"
            class="mt-1.5 w-full min-h-11 rounded-xl border border-slate-600 bg-slate-950 px-3 py-2 text-base font-semibold text-white">
            <option value="">Select an authorized player</option>
            <option v-for="p in players" :key="p.id" :value="p.id">#{{ p.jersey || '–' }} · {{ p.preferred_name || 'Player' }}</option>
          </select>
        </label>
        <div v-if="selected" class="flex items-center gap-2.5">
          <img v-if="selected.photo_url && !selected.photo_url.startsWith('sdl-private-avatar:')"
            :src="selected.photo_url" alt="" class="h-11 w-11 shrink-0 rounded-xl object-cover">
          <div class="min-w-0">
            <p class="truncate text-sm font-bold text-white">{{ selected.preferred_name }}</p>
            <p class="text-xs sdl-muted">{{ sessions.length }} session{{ sessions.length===1?'':'s' }}</p>
          </div>
          <button type="button" @click="$emit('open-profile',selected)" class="sdl-secondary ml-auto px-3 py-2 text-xs font-semibold">Profile →</button>
        </div>
      </div>
      <template v-if="!contextOnly">
      <p v-if="busy" class="rounded-xl bg-slate-950 p-4 text-sm text-slate-300" role="status">
        Checking access and loading permitted measurements…
      </p>
      <p v-if="error" class="rounded-xl border border-amber-700 bg-amber-950/30 p-4 text-sm text-amber-200" role="alert">{{ error }}</p>
      <p v-if="!busy && !error && selectedId && sessions.length===0" class="rounded-xl border border-dashed border-slate-600 p-4 text-sm text-slate-300">
        No permitted measurements are recorded for this player.
      </p>
      <template v-if="!busy && !error && sessions.length">
        <div class="grid grid-cols-1 gap-3.5" :class="recordedMetrics.length > 1 ? 'sm:grid-cols-2 xl:grid-cols-3' : ''">
          <article v-for="m in recordedMetrics" :key="m.key" class="sdl-inset space-y-2 p-4">
            <div class="flex items-baseline justify-between gap-2">
              <p class="text-xs font-bold uppercase tracking-wider sdl-muted">{{ m.name }}</p>
              <span v-if="points(sessions,m)" class="rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2 py-0.5 text-xs font-bold tabular-nums text-emerald-300">{{ delta(sessions,m) }}</span>
            </div>
            <p class="text-3xl font-black tabular-nums tracking-tight text-white">{{ value(last(sessions,m),m) }}</p>
            <template v-if="points(sessions,m)">
              <svg viewBox="0 0 240 75" role="img" :aria-label="m.name+' trend for '+selected.preferred_name"
                class="h-20 w-full" preserveAspectRatio="none">
                <line x1="8" x2="232" y1="65" y2="65" stroke="#475569" stroke-width="1" stroke-opacity="0.45"></line>
                <polyline :points="points(sessions,m)" fill="none" :stroke="m.color" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"></polyline>
                <circle v-if="lastPoint(sessions,m)" :cx="lastPoint(sessions,m).x" :cy="lastPoint(sessions,m).y" r="4.5" :fill="m.color"></circle>
              </svg>
              <div class="flex justify-between text-xs sdl-muted">
                <span>{{ value(first(sessions,m),m) }} start</span>
                <span>Latest</span>
              </div>
            </template>
            <p v-else class="text-xs sdl-muted">One recorded result · no comparison yet</p>
          </article>
        </div>
        <details class="border-t border-slate-700 pt-3">
          <summary class="cursor-pointer py-2 text-sm font-bold text-white">Official performance history ({{ sessions.length }})</summary>
          <div class="mt-3 overflow-x-auto">
            <table class="w-full text-left text-sm" :class="recordedMetrics.length > 3 ? 'min-w-[610px]' : ''">
              <thead><tr class="border-b border-slate-600 text-slate-400">
                <th scope="col" class="p-2">Date</th><th v-for="m in recordedMetrics" :key="m.key" scope="col" class="p-2">{{ m.name }} ({{ m.unit }})</th>
              </tr></thead>
              <tbody><tr v-for="row in sessions" :key="row.id" class="border-b border-slate-800 text-slate-200">
                <td class="p-2">{{ row.session_date }}</td><td v-for="m in recordedMetrics" :key="m.key" class="p-2">{{ row[m.key] ?? '–' }}</td>
              </tr></tbody>
            </table>
          </div>
        </details>
        <details class="text-xs sdl-muted">
          <summary class="cursor-pointer py-1">About these measurements</summary>
          <p class="mt-1.5 leading-relaxed">Compare results only within the same testing protocol. Only current recorded results appear here; superseded measurements remain in revision history. These are not automatically approved medical or coaching benchmarks. Lower sprint times are faster; no injury-risk claim is made.</p>
        </details>
      </template>
      </template>
    </section>
  `
};
