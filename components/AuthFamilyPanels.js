// AUTH-01: presentation only. No new RPCs, grants, token generation or account mutations.
// Manager roster is the existing server-scoped projection. Family fields stay unknown
// until the dedicated SDL-004 invitation/association contract returns them.
export const GuardianInvitationCenter={
 name:'GuardianInvitationCenter',
 props:{controller:{type:Object,required:true},pilot:{type:Object,required:true}},
 setup(props){
  const expanded=Vue.ref(''),query=Vue.ref(''),open=Vue.ref(false);
  const rows=Vue.computed(()=>props.controller.denied.value||props.controller.loading.value||props.controller.error.value?[]:props.controller.rows.value);
  const visible=Vue.computed(()=>rows.value.filter(p=>String(p.preferred_name||'').toLowerCase().includes(query.value.toLowerCase())||String(p.jersey||'').includes(query.value.replace(/^#/,''))));
  Vue.watch(()=>rows.value.map(p=>p.id).join('|'),()=>{if(!rows.value.some(p=>p.id===expanded.value))expanded.value='';},{flush:'sync'});
  return {expanded,query,open,rows,visible};
 },
 template:`
 <details class="sdl-panel my-4 p-4 space-y-3" aria-label="Team Settings" @toggle="open=$event.target.open">
  <summary class="min-h-11 cursor-pointer py-2 text-lg font-bold">Team Settings</summary>
  <section v-if="open" aria-label="Player and Guardian Management" class="space-y-4">
   <div class="flex flex-wrap items-center justify-between gap-2"><div><h2 class="text-xl font-bold">Player &amp; Guardian Management</h2><p class="text-xs sdl-muted">Your authorized roster · invitations and family links</p></div><button type="button" class="sdl-secondary px-3 py-2 text-sm" :disabled="controller.loading.value||controller.writeBusy.value||controller.denied.value||!controller.teams.value.length" @click="controller.openRegistration()">+ Add player</button></div>
   <p class="text-xs sdl-muted">Add player opens the existing registration form above. No additional player creation mechanism is used.</p>
   <div class="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Guardian invitation summary">
    <div class="sdl-inset p-3"><p class="text-xs sdl-muted">Players loaded</p><p class="text-2xl font-bold">{{ rows.length }}</p><p v-if="controller.nextAfter.value" class="text-xs sdl-muted">More in roster</p></div>
    <div v-for="label in ['With linked guardians','Pending invitations','Without linked guardians']" :key="label" class="sdl-inset p-3"><p class="text-xs sdl-muted">{{ label }}</p><p class="text-xl font-bold">—</p><p class="text-xs sdl-muted">Not available</p></div>
   </div>
   <p role="status" class="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-sm text-amber-300">Invitation and guardian status services are not available yet. Roster access alone does not authorize family information.</p>
   <label class="block text-sm font-semibold">Find an authorized player<input v-model="query" placeholder="Name or jersey" class="mt-1 w-full min-h-11 rounded-lg border border-slate-600 bg-slate-950 p-3"/></label>
   <p v-if="!visible.length" class="text-sm sdl-muted">No players available in the current roster view.</p>
   <article v-for="p in visible" :key="p.id" class="sdl-inset overflow-hidden">
    <button type="button" @click="expanded=expanded===p.id?'':p.id" :aria-expanded="expanded===p.id" class="flex min-h-16 w-full items-center gap-3 p-3 text-left"><span class="grid h-11 w-11 shrink-0 place-content-center rounded-lg bg-blue-950 font-bold text-cyan-200">#{{p.jersey||'–'}}</span><span class="min-w-0 flex-1"><strong class="block break-words">{{p.preferred_name||'Player'}}</strong><small class="text-slate-400">{{p.team_name||'Authorized team'}}</small></span><span class="text-xs sdl-muted">Status unavailable</span></button>
    <div v-if="expanded===p.id" class="space-y-3 border-t border-slate-700 p-3">
     <p class="text-sm font-semibold">Associated guardians</p><p class="text-sm sdl-muted">Not available. This does not mean there are no linked guardians.</p>
     <fieldset disabled class="space-y-3 opacity-70"><legend class="mb-2 text-sm font-bold">New guardian invitation · awaiting service</legend>
      <label class="block text-sm">Guardian name<input class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3" autocomplete="off"/></label>
      <label class="block text-sm">Email address<input type="email" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3" autocomplete="off"/></label>
      <label class="block text-sm">Relationship<select class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3"><option>Choose relationship</option><option>Parent</option><option>Legal guardian</option></select></label>
      <label class="block text-sm">Mobile number (optional)<input type="tel" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3" autocomplete="off"/></label>
      <p class="text-xs sdl-muted">Additional children require verified eligibility. Multiple guardians are supported by the planned service.</p>
      <div class="grid grid-cols-2 gap-2"><button type="button" class="sdl-primary px-2 py-2 text-sm">Generate invitation</button><button type="button" class="sdl-secondary px-2 py-2 text-sm">Send by email</button><button type="button" class="sdl-secondary px-2 py-2 text-sm">Copy link</button><button type="button" class="sdl-secondary px-2 py-2 text-sm">Share on WhatsApp</button><button type="button" class="sdl-secondary px-2 py-2 text-sm">Resend</button><button type="button" class="sdl-secondary px-2 py-2 text-sm">Revoke pending</button><button type="button" class="sdl-secondary col-span-2 px-2 py-2 text-sm">Request association correction</button></div>
     </fieldset>
    </div>
   </article>
   <p class="text-xs sdl-muted">Planned invitation states: Not invited · Pending · Registered and linked · Expired · Revoked. No state is inferred from roster membership.</p>
  </section>
 </details>`
};
export const AccountFamilyPanel={
 name:'AccountFamilyPanel',
 props:{user:{type:Object,required:true},players:{type:Array,default:()=>[]},links:{type:Array,default:()=>[]},loading:Boolean},
 setup(props){
  const relationship=p=>props.links.find(l=>l.athlete_id===p.athlete_id&&l.status==='verified')?.relationship||'Not recorded';
  const emailVerified=Vue.computed(()=>Boolean(props.user.email_confirmed_at));
  return {relationship,emailVerified};
 },
 template:`
 <div class="space-y-4" aria-label="Account and family management">
  <section class="sdl-panel space-y-3 p-4" aria-label="My account"><h2 class="sdl-section-title">My account</h2>
   <dl class="space-y-2 text-sm"><div><dt class="sdl-muted">Full name</dt><dd>Account profile service pending</dd></div><div><dt class="sdl-muted">Email</dt><dd class="break-all">{{user.email||'Not available'}} · {{emailVerified?'Verified':'Verification status unavailable'}}</dd></div><div><dt class="sdl-muted">Mobile number</dt><dd>Not available · not a login method</dd></div><div><dt class="sdl-muted">Google connection</dt><dd>Not available yet</dd></div></dl>
   <div class="flex flex-wrap gap-2"><button type="button" disabled class="sdl-secondary px-3 py-2 text-sm opacity-60">Edit account details</button><button type="button" disabled class="sdl-secondary px-3 py-2 text-sm opacity-60">Manage password</button></div><p class="text-xs sdl-muted">Use Preferences below to change language.</p>
  </section>
  <section class="sdl-panel space-y-3 p-4" aria-label="My children"><h2 class="sdl-section-title">My children</h2><p v-if="loading" role="status" class="text-sm sdl-muted">Loading available family profiles…</p>
   <article v-for="p in players" :key="p.id" class="sdl-inset p-3"><p class="font-bold">{{p.preferred_name||'Player'}}</p><p class="text-xs sdl-muted">#{{p.jersey||'–'}} · {{p.team_name||'Team not available'}} · {{relationship(p)}}</p></article>
   <p v-if="!loading&&!players.length" class="text-sm sdl-muted">No linked player profiles are available in this workspace. Switch to Family if available.</p>
   <p class="text-sm sdl-muted">Pending invitations: unavailable until the invitation service is connected.</p><button type="button" disabled class="sdl-secondary px-3 py-2 text-sm opacity-60">Request family association correction</button>
  </section>
  <section class="sdl-panel space-y-2 p-4" aria-label="Privacy and consent overview"><h2 class="sdl-section-title">Privacy and consent</h2><p class="text-sm sdl-muted">Account access, guardian association and optional media sharing are separate. Existing media consent controls remain available in your authorized Family workspace.</p><p class="text-xs sdl-muted">The new account privacy notice and correction service await approved backend integration.</p></section>
 </div>`
};
