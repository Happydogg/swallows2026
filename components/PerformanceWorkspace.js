import { usePerformanceWorkspace, usePerformanceReview } from '../composables/usePerformanceWorkspace.js';
import { measurementToday } from '../js/performanceService.js';
import { fetchPerformancePlayer } from '../js/accountContextService.js';
import { PerformanceInbox } from './PerformanceInbox.js';

const inputClass = 'mt-1 block min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 py-2 text-base text-white';
const buttonClass = 'sdl-primary min-h-11 rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50';
const secondaryClass = 'sdl-secondary min-h-11 px-3 py-2 text-sm font-semibold disabled:opacity-50';
const statuses = {pending:'Pending review', approved:'Official', rejected:'Rejected', correction_requested:'Correction requested'};

export const PerformanceWorkspace = {
  name:'PerformanceWorkspace',
  components:{PerformanceInbox},
  props:{
    auth:{type:Object,required:true},
    mode:{type:String,required:true},
    players:{type:Array,required:true},
    fixedPlayerId:{type:String,default:null},
    teams:{type:Array,default:()=>[]},
    selectedTeamId:{type:String,default:''},
    athleteV1Enabled:{type:Boolean,default:false},
    organized:{type:Boolean,default:false}
  },
  emits:['updated'],
  setup(props,{emit}) {
    const choice = Vue.ref(''), reviewTeam = Vue.ref(''), entryTeamId = Vue.ref(''), protocolField = Vue.ref(null);
    const playerId = Vue.computed(()=>{
      const id = props.fixedPlayerId ?? choice.value;
      return props.players.some(player=>player.id===id) ? id : '';
    });
    const activePlayer = Vue.computed(()=>props.players.find(p=>p.id===playerId.value) || null);
    const scopedPlayer = Vue.shallowRef(null);
    const scopeError = Vue.ref('');
    const authorizedTeamIds = Vue.computed(()=>{
      if (props.teams.length) return new Set(props.teams.map(t=>t.id));
      return null;
    });
    const entryTeamOptions = Vue.computed(()=>{
      const p = activePlayer.value;
      if (!p) return [];
      const rawIds = props.athleteV1Enabled && props.mode === 'family'
        ? scopedPlayer.value?.team_ids ?? []
        : p.team_ids?.length ? p.team_ids : p.team_id ? [p.team_id] : [];
      const ids = authorizedTeamIds.value ? rawIds.filter(id=>authorizedTeamIds.value.has(id)) : rawIds;
      const uniqueIds = [...new Set(ids)];
      const known = new Map(props.teams.map(t=>[t.id,t.name]));
      return uniqueIds.map(id=>({id,name:known.get(id) || (p.team_id===id && p.team_name ? p.team_name : 'Assigned team')}));
    });
    // Keep displayed entryTeamId strictly synchronized with valid authorized options; clear stale selections
    // on player, role, workspace, or team-list transitions so displayed team ALWAYS equals submitted team.
    Vue.watch(
      () => [props.mode, props.auth.authUser.value?.id || '', playerId.value, props.selectedTeamId, entryTeamOptions.value.map(t=>t.id).join('|')],
      ([modeNext, userNext, playerNext, preferred], prev) => {
        const opts = entryTeamOptions.value;
        const contextChanged = !prev || prev[0] !== modeNext || prev[1] !== userNext || prev[2] !== playerNext || prev[3] !== preferred;
        if (preferred && opts.some(t=>t.id===preferred)) {
          entryTeamId.value = preferred;
        } else if (opts.length === 1) {
          entryTeamId.value = opts[0].id;
        } else if (contextChanged || !opts.some(t=>t.id===entryTeamId.value)) {
          entryTeamId.value = '';
        }
      },
      { immediate: true, flush: 'sync' }
    );
    const resolvedEntryTeamId = Vue.computed(() =>
      entryTeamOptions.value.some(t=>t.id===entryTeamId.value) ? entryTeamId.value : ''
    );
    Vue.watch(() => [
      props.athleteV1Enabled, props.mode, playerId.value, props.auth.accountContext?.value,
      props.mode === 'coach' ? resolvedEntryTeamId.value : null,
      props.auth.authUser.value?.id, props.auth.authError.value
    ], async ([enabled,mode,playerId,context,teamId,userId,authError],_previous,onCleanup) => {
      scopedPlayer.value = null;
      scopeError.value = '';
      if (!enabled || !playerId || !context || context.user_id !== userId || authError ||
          !['coach','family'].includes(mode) || (mode === 'coach' && !teamId)) return;
      const identity = props.auth.captureIdentity();
      const request = new AbortController();
      onCleanup(() => request.abort());
      const current = () => !request.signal.aborted && props.auth.isCurrentIdentity(identity);
      try {
        const row = await fetchPerformancePlayer(context, {
          role: mode === 'coach' ? 'coach' : 'guardian', playerId, teamId
        }, {signal: request.signal});
        if (current()) scopedPlayer.value = row;
      } catch {
        if (current()) scopeError.value = 'Could not verify roster permissions. Reopen the measurement workspace to retry.';
      }
    }, {immediate: true, flush: 'sync'});
    const teamAuthorized = id => Boolean(id) && entryTeamOptions.value.some(t=>t.id===id) &&
      (props.mode !== 'coach' || scopedPlayer.value?.team_ids.includes(id) === true);
    const scopeActions = () => (props.mode === 'coach' ? scopedPlayer.value : activePlayer.value)?.scope_actions;
    const canEnterOfficial = () => scopeActions()?.enter_official_statistics === true;
    const canCorrectOfficial = () => scopeActions()?.correct_official_statistics === true;
    const context = () => !props.auth.authError.value && props.auth.authUser.value?.id;
    const onUpdated = id => emit('updated',id);
    const workspace = usePerformanceWorkspace({
      auth:props.auth,
      mode:()=>props.mode,
      playerId:()=>playerId.value,
      athleteV1Enabled:()=>props.athleteV1Enabled,
      teamId:()=>props.athleteV1Enabled ? (resolvedEntryTeamId.value || null) : null,
      teamAuthorized,
      canEnterOfficial,
      canCorrectOfficial,
      context,
      onUpdated
    });
    const teamAllowed = id => props.mode==='coach' && !!id && props.teams.some(team=>team.id===id);
    const review = usePerformanceReview({auth:props.auth,teamAllowed,context,onUpdated:id=>{
      if (workspace.ready.value && playerId.value===id) void workspace.refresh();
      onUpdated(id);
    }});
    Vue.watch(()=>[props.mode,context(),props.teams.map(team=>team.id).join('|')],([mode])=>{
      reviewTeam.value = mode==='coach' ? props.teams[0]?.id || '' : '';
    },{immediate:true});
    // Layout state never changes access or the selected player/review controllers.
    const section = Vue.ref('overview');
    const sections = Vue.computed(()=>[
      {id:'overview',label:'Overview'},
      {id:'record',label:'Record'},
      ...(props.mode==='coach' && props.teams.length ? [{id:'review',label:'Review'}] : [])
    ]);
    const sectionBusy = Vue.computed(()=>workspace.busy.value || review.busy.value);
    function chooseSection(id) {
      if (!sectionBusy.value && sections.value.some(item=>item.id===id)) section.value=id;
    }
    Vue.watch(()=>[props.mode,context()],()=>{
      section.value='overview';
      choice.value='';
    },{flush:'sync'});
    Vue.watch(()=>props.players.map(player=>player.id).join('|'),()=>{
      if (choice.value && !props.players.some(player=>player.id===choice.value)) choice.value='';
    },{flush:'sync'});
    Vue.watch(sections,items=>{
      if (!items.some(item=>item.id===section.value)) section.value='overview';
    },{flush:'sync'});
    function startCorrection(row) {
      workspace.correct(row);
      if (workspace.correcting.value) {
        if (props.organized) section.value='record';
        void Vue.nextTick(()=>protocolField.value?.focus?.());
      }
    }
    const teamLabelFor = id => {
      if (!id) return 'Team unattributed';
      return props.teams.find(t=>t.id===id)?.name || (activePlayer.value?.team_id===id ? activePlayer.value.team_name : 'Team');
    };
    return {...workspace,startCorrection,protocolField,playerId,choice,reviewTeam,entryTeamId,entryTeamOptions,resolvedEntryTeamId,teamLabelFor,section,sections,sectionBusy,chooseSection,scopeError,inboxController:Vue.markRaw(review),
      inputClass,buttonClass,secondaryClass,statuses,today:measurementToday,
      earlier:row=>workspace.rows.value.find(item=>item.id===row.supersedes)};
  },
  template:`
    <section class="sdl-panel my-4 space-y-4 p-4 sm:p-5" aria-label="Performance measurements">
      <header v-if="!organized" class="flex flex-wrap items-center justify-between gap-3">
        <h2 class="text-xl font-bold">Performance measurements</h2>
        <button v-if="playerId" type="button" :class="secondaryClass" :disabled="busy" @click="refresh">Refresh measurements</button>
      </header>
      <slot v-if="organized" name="player-context" :section="section"></slot>
      <label v-if="fixedPlayerId===null" class="block max-w-lg text-sm font-semibold">Choose player
        <select v-model="choice" :class="inputClass">
          <option value="">Select an authorized player</option>
          <option v-for="p in players" :key="p.id" :value="p.id">{{ p.preferred_name || 'Player' }}{{ p.jersey ? ' · #'+p.jersey : '' }}</option>
        </select>
      </label>
      <nav v-if="organized" class="sdl-tabs flex flex-wrap gap-2 p-1.5" aria-label="Statistics sections">
        <button v-for="item in sections" :key="item.id" type="button" :aria-pressed="section===item.id"
          :disabled="sectionBusy" @click="chooseSection(item.id)"
          :class="section===item.id ? 'bg-blue-700 text-white' : 'text-slate-300 hover:bg-slate-800'"
          class="min-h-11 flex-1 rounded-lg px-3 py-2 text-sm font-semibold focus-visible:outline focus-visible:outline-2 focus-visible:outline-cyan-300 disabled:opacity-60">{{ item.label }}</button>
      </nav>
      <slot v-if="organized && section==='overview'" name="overview"></slot>
      <header v-if="organized && section==='record'" class="flex flex-wrap items-center justify-between gap-2">
        <h2 class="text-lg font-bold">Record measurement</h2>
        <button v-if="playerId" type="button" :class="secondaryClass" :disabled="busy" @click="refresh">Refresh</button>
      </header>
      <p v-if="organized && !playerId && players.length && section!=='review'" class="text-sm sdl-muted">Choose an authorized player to continue.</p>
      <p v-if="!players.length" class="text-sm sdl-muted">No players are available in this scope.</p>
      <p v-if="busy" class="text-sm sdl-muted" role="status">Updating performance measurements…</p>
      <p v-if="error" class="break-words text-sm text-rose-300" role="alert">{{ error }}</p>
      <p v-if="scopeError" class="break-words text-sm text-rose-300" role="alert">{{ scopeError }}</p>
      <p v-if="notice" class="text-sm text-emerald-200" role="status">{{ notice }}</p>
      <form v-if="ready && (!organized || section==='record')" class="space-y-4 border-t border-slate-700 pt-4" @submit.prevent="save">
        <h3 class="font-semibold">{{ correcting ? 'Correct official measurement' : (official ? 'Enter official measurement' : (mode==='family' ? 'Submit for coach review' : 'Official measurement unavailable')) }}</h3>
        <label v-if="athleteV1Enabled && !correcting && entryTeamOptions.length > 1" class="block text-sm font-semibold">Team context
          <select v-model="entryTeamId" required :disabled="busy" :class="inputClass">
            <option value="">Choose team for this measurement</option>
            <option v-for="t in entryTeamOptions" :key="t.id" :value="t.id">{{ t.name }}</option>
          </select>
        </label>
        <p v-else-if="athleteV1Enabled && !correcting && entryTeamOptions.length === 1" class="text-xs sdl-muted">
          Team context: <strong class="text-white">{{ entryTeamOptions[0].name }}</strong>
        </p>
        <p v-if="athleteV1Enabled && !correcting && mode!=='family' && !official" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-xs text-amber-200">
          {{ !hasAuthorizedTeam ? 'Select an authorized team for this player before recording an official measurement.' : 'Official performance entry permission is not granted for the selected player and team scope.' }}
        </p>
        <p v-else-if="athleteV1Enabled && !correcting && mode==='family' && !hasAuthorizedTeam" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/25 p-3 text-xs text-amber-200">
          Select an authorized team before submitting a parent measurement for coach review.
        </p>
        <fieldset :disabled="busy || (!canSubmit && athleteV1Enabled)" class="space-y-3">
          <div class="grid gap-3 sm:grid-cols-2">
            <label class="text-sm font-semibold sm:col-span-2">Measurement protocol
              <select ref="protocolField" v-model="form.protocolId" required :class="inputClass">
                <option value="">Choose a protocol</option>
                <option v-for="p in protocols" :key="p.id" :value="p.id">{{ p.label }} ({{ p.unit }})</option>
              </select>
            </label>
            <label class="text-sm font-semibold">Value{{ unit ? ' ('+unit+')' : '' }}
              <input v-model="form.value" type="number" inputmode="decimal" step="any" max="500" required :class="inputClass">
            </label>
            <label class="text-sm font-semibold">Measurement date
              <input v-model="form.date" type="date" min="1900-01-01" :max="today()" required :class="inputClass">
            </label>
          </div>
          <label class="block text-sm font-semibold">Measurement evidence
            <textarea v-model="form.evidence" required maxlength="1000" rows="2" :class="inputClass"></textarea>
          </label>
          <label v-if="correcting" class="block text-sm font-semibold">Correction reason
            <textarea v-model="form.reason" required maxlength="500" rows="2" :class="inputClass"></textarea>
          </label>
          <div class="flex flex-wrap gap-2">
            <button type="submit" :disabled="busy || (athleteV1Enabled && !canSubmit)" :class="buttonClass">{{ correcting ? 'Save official correction' : (official ? 'Save official result' : 'Submit for review') }}</button>
            <button v-if="correcting" type="button" class="min-h-11 rounded-lg bg-slate-700 px-4" @click="clearForm">Cancel correction</button>
          </div>
        </fieldset>
      </form>
      <div v-if="ready && (!organized || section==='overview')" class="space-y-3 border-t border-slate-700/70 pt-4">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <h3 class="sdl-section-title">Measurement history</h3>
          <button v-if="organized && playerId" type="button" :class="secondaryClass" :disabled="busy" @click="refresh">Refresh</button>
        </div>
        <p v-if="!rows.length" class="text-sm sdl-muted">No measurements have been entered yet.</p>
        <div v-else class="space-y-2.5">
          <article v-for="row in rows" :key="row.id" class="sdl-inset space-y-2 p-3.5">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h4 class="font-semibold">{{ row.protocol_label || row.protocol_id }}</h4>
              <span class="rounded-full px-2.5 py-0.5 text-xs font-semibold" :class="row.superseded_by ? 'bg-slate-800 text-slate-300' : row.status==='approved' ? 'bg-emerald-950 text-emerald-200' : 'bg-slate-800 text-slate-200'">{{ row.superseded_by ? 'Superseded' : statuses[row.status] }}</span>
            </div>
            <p class="flex flex-wrap items-baseline gap-x-3 gap-y-1"><strong class="text-lg tabular-nums" :class="row.superseded_by ? 'text-slate-400 line-through' : 'text-white'">{{ row.value }} {{ row.unit }}</strong><span class="text-xs sdl-muted">{{ row.measurement_date }}</span><span class="text-xs sdl-muted">· {{ teamLabelFor(row.team_id) }}</span></p>
            <p v-if="row.evidence" class="whitespace-pre-wrap break-words text-sm sdl-muted">{{ row.evidence }}</p>
            <p v-if="row.review_note" class="whitespace-pre-wrap break-words text-sm text-cyan-200">Coach note: {{ row.review_note }}</p>
            <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
              <details class="text-xs sdl-muted">
                <summary class="cursor-pointer py-1">Revision {{ row.revision }}</summary>
                <div class="mt-1 space-y-1">
                  <p v-if="earlier(row)">Previous result: {{ earlier(row).value }} {{ earlier(row).unit }} · {{ earlier(row).measurement_date }}</p>
                  <p v-else-if="row.supersedes">Previous result is outside the loaded history.</p>
                  <p v-for="(event,index) in row.history" :key="index" class="break-words">{{ event.action?.replaceAll('_',' ') }} · {{ event.at }}<span v-if="event.details?.reason || event.details?.note"> · {{ event.details.reason || event.details.note }}</span></p>
                </div>
              </details>
              <button v-if="canCorrectRow(row)" type="button" class="sdl-secondary px-3 py-1.5 text-xs font-semibold" :disabled="busy" @click="startCorrection(row)">Correct official result</button>
            </div>
          </article>
        </div>
      </div>
      <template v-if="mode==='coach' && teams.length && (!organized || section==='review')">
        <label class="block max-w-lg text-sm font-semibold">Team to review
          <select v-model="reviewTeam" :class="inputClass">
            <option v-for="team in teams" :key="team.id" :value="team.id">{{ team.name }}</option>
          </select>
        </label>
        <performance-inbox v-if="reviewTeam" :controller="inboxController" :team-id="reviewTeam"></performance-inbox>
      </template>
    </section>`
};
