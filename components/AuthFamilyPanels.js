// AUTH-01 Phase 2: use server-scoped roster and exact-team onboarding RPCs.
// All PII, token and form state is ephemeral and cleared on scope loss/unmount.
import {resolveAuthRedirect} from '../js/onboardingConsent02.js';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const states={pending:'Pending',expired:'Expired',revoked:'Revoked',redeemed:'Registered / redeemed',needs_review:'Needs review',requires_reissue:'Requires reissue'};
const emptyForm=()=>({name:'',email:'',relationship:'parent',mobile:''});
export function validateInvitationList(value){
 if(!Array.isArray(value)||value.length>50||new Set(value.map(v=>v.id)).size!==value.length||value.some(v=>!uuid.test(v.id??'')||!Object.hasOwn(states,v.status)||!Number.isInteger(v.revision)||!Array.isArray(v.players)||v.players.some(p=>!uuid.test(p.id??''))))throw Error('Invalid invitation response');
 return value.map(v=>({id:v.id,status:v.status,revision:v.revision,name:String(v.name||''),email:String(v.email||''),relationship:String(v.relationship||''),expires_at:String(v.expires_at||''),dispute_reason:String(v.dispute_reason||''),players:v.players.map(p=>({id:p.id,name:String(p.name||''),jersey:p.jersey,association_status:p.association_status}))}));
}
export const GuardianInvitationCenter={
 name:'GuardianInvitationCenter',
 props:{controller:{type:Object,required:true},service:{type:Object,required:true},embedded:{type:Boolean,default:false},active:{type:Boolean,default:false}},
 emits:['select-team','open-roster'],
 setup(props){
  const expanded=Vue.ref(''),query=Vue.ref(''),open=Vue.ref(Boolean(props.embedded&&props.active)),selected=Vue.ref([]),form=Vue.ref(emptyForm()),invites=Vue.ref([]),cursor=Vue.ref(null),listReady=Vue.ref(false),statusByPlayer=Vue.ref({}),busy=Vue.ref(false),error=Vue.ref(''),notice=Vue.ref(''),link=Vue.ref(''),linkRecipient=Vue.ref(''),linkDelivery=Vue.ref(''),review=Vue.ref(null),confirmation=Vue.ref(null),writeUncertain=Vue.ref(false);
  let epoch=0,abort=null;
  const scope=Vue.computed(()=>{const c=props.controller,t=c.teamId.value;return ['manager','club_admin'].includes(c.role.value)&&!c.denied.value&&!c.loading.value&&!c.error.value&&uuid.test(t||'')&&c.teams.value.some(row=>row.id===t)?t:''});
  const rows=Vue.computed(()=>scope.value?props.controller.rows.value.filter(p=>uuid.test(p.id??'')&&Array.isArray(p.team_ids)&&p.team_ids.includes(scope.value)):[]);
  const visible=Vue.computed(()=>rows.value.filter(p=>String(p.preferred_name||'').toLowerCase().includes(query.value.toLowerCase())||String(p.jersey||'').includes(query.value.replace(/^#/,''))));
  const checked=Vue.computed(()=>rows.value.filter(p=>Array.isArray(statusByPlayer.value[p.id])).length);
  const linked=Vue.computed(()=>rows.value.filter(p=>statusByPlayer.value[p.id]?.some(g=>g.status==='verified'&&!g.team_restricted)).length);
  const summaryReady=Vue.computed(()=>!props.controller.nextAfter.value&&checked.value===rows.value.length&&!!scope.value);
  const eligible=Vue.computed(()=>selected.value.length>0&&selected.value.length<=10&&new Set(selected.value).size===selected.value.length&&selected.value.every(id=>rows.value.some(p=>p.id===id)));
  function clearLink(){link.value='';linkRecipient.value='';linkDelivery.value='';}
  function clear(){epoch++;abort?.abort();abort=null;expanded.value='';query.value='';selected.value=[];form.value=emptyForm();invites.value=[];cursor.value=null;listReady.value=false;statusByPlayer.value={};busy.value=false;error.value='';notice.value='';clearLink();review.value=null;confirmation.value=null;writeUncertain.value=false;}
  Vue.watch(scope,next=>{clear();if(props.embedded&&props.active&&next){open.value=true;void loadList();}},{flush:'sync'});
  Vue.watch(()=>props.active,isActive=>{if(!props.embedded)return;open.value=Boolean(isActive);if(isActive&&scope.value)void loadList();else if(!isActive)clear();},{immediate:true});
  Vue.watch(()=>rows.value.map(p=>p.id).join('|'),()=>{selected.value=selected.value.filter(id=>rows.value.some(p=>p.id===id));if(expanded.value&&!rows.value.some(p=>p.id===expanded.value)){expanded.value='';review.value=null;}},{flush:'sync'});
  Vue.onUnmounted(clear);
  async function run(work,apply,{write=false}={}){
   if(!scope.value||!open.value||busy.value||(write&&writeUncertain.value))return false;
   const team=scope.value,n=++epoch,c=new AbortController();abort=c;busy.value=true;error.value='';notice.value='';const timer=setTimeout(()=>c.abort(),15000);
   const current=()=>n===epoch&&team===scope.value&&open.value&&!c.signal.aborted;
   try{const data=await work(team,c.signal);if(!current()){if(n===epoch&&scope.value===team){if(write)writeUncertain.value=true;error.value=write?'Outcome unconfirmed. Refresh the invitation list before any retry.':'Request interrupted. Refresh before retrying.';}return false;}apply(data);return true;}
   catch(e){if(n===epoch&&team===scope.value&&open.value){if([401,403].includes(e.status)){invites.value=[];statusByPlayer.value={};listReady.value=false;cursor.value=null;selected.value=[];form.value=emptyForm();clearLink();review.value=null;confirmation.value=null;}if(write){writeUncertain.value=true;clearLink();}error.value=e.status===409?'Invitation changed. Refresh the list before retrying.':e.status===403||e.status===401?'Access unavailable. Refresh your account permissions.':e.status===429?'Request limit reached. Try again later.':write?'The change could not be confirmed. Refresh the list before retrying.':'Could not load authorized invitation data. Refresh and try again.';}return false;}
   finally{clearTimeout(timer);if(n===epoch){busy.value=false;abort=null;}}
  }
  async function loadList(append=false){if(busy.value||!scope.value||!open.value||(append&&!cursor.value))return;const after=append?cursor.value:null;if(!append){invites.value=[];cursor.value=null;listReady.value=false;clearLink();}await run((t,s)=>props.service.list(t,after,s),data=>{const page=validateInvitationList(data);if(append&&page.some(v=>invites.value.some(i=>i.id===v.id)))throw Error('Duplicate page');invites.value=append?[...invites.value,...page]:page;cursor.value=page.length===50?page.at(-1).id:null;listReady.value=true;writeUncertain.value=false;});}
  function toggle(event){open.value=!!event.target.open;if(open.value)void loadList();else clear();}
  async function showPlayer(id){if(busy.value)return;expanded.value=expanded.value===id?'':id;review.value=null;if(!expanded.value||!rows.value.some(p=>p.id===id))return;statusByPlayer.value={...statusByPlayer.value,[id]:null};await run((t,s)=>props.service.guardianStatus(t,id,s),data=>{if(!Array.isArray(data)||data.some(g=>!uuid.test(g.guardian_id??'')||typeof g.status!=='string'||typeof g.team_restricted!=='boolean'))throw Error('Invalid guardian status');statusByPlayer.value={...statusByPlayer.value,[id]:data.map(g=>({guardian_id:g.guardian_id,name:String(g.name||'Guardian'),relationship:String(g.relationship||''),status:g.status,team_restricted:g.team_restricted}))};});}
  function receiveLink(data,fallbackEmail=''){const recipient=typeof data?.email==='string'&&data.email.trim()?data.email.trim():String(fallbackEmail||'').trim();const delivery=data?.delivery_status??'';if(!uuid.test(data?.id??'')||!/^[a-f0-9]{64}$/.test(data?.token??'')||!recipient||(delivery!==''&&!['accepted','failed'].includes(delivery)))throw Error('Invalid invitation receipt');const inviteBase=resolveAuthRedirect()||'https://sdl-ux-live.pages.dev/';link.value=inviteBase+'#guardian-invite='+data.token;linkRecipient.value=recipient;linkDelivery.value=delivery;listReady.value=false;notice.value=delivery==='accepted'?'Invitation email sent to '+recipient+'. Backup private link also ready below.':delivery==='failed'?'Invitation issued for '+recipient+', but automatic email delivery failed. Copy the private link below to share manually, or refresh invitations to resend.':'Private link generated. Copy it now. Do not invite real families until the onboarding acceptance gates are complete.';}
  async function issue(){if(!eligible.value||!listReady.value||!form.value.name.trim()||!form.value.email.trim())return;clearLink();const recipient=form.value.email.trim().toLowerCase();const copy={...form.value,mobile:form.value.mobile.trim()||null};const ok=await run((t,s)=>props.service.issue(t,[...selected.value],copy,s),data=>receiveLink(data,recipient),{write:true});if(ok){form.value=emptyForm();selected.value=[];}}
  function ask(kind,row){if(busy.value||writeUncertain.value||!listReady.value||!invites.value.some(i=>i.id===row.id&&i.revision===row.revision))return;confirmation.value={kind,row};}
  async function commit(){const p=confirmation.value;confirmation.value=null;if(!p||!listReady.value||!invites.value.some(i=>i.id===p.row.id&&i.revision===p.row.revision))return;clearLink();if(p.kind==='rotate'){await run((_t,s)=>props.service.rotate(p.row.id,p.row.revision,s),data=>receiveLink(data,p.row.email),{write:true});}else if(p.kind==='revoke'){const ok=await run((_t,s)=>props.service.revoke(p.row.id,p.row.revision,s),()=>{listReady.value=false;notice.value='Pending invitation revoked. Existing guardian links are unchanged.';},{write:true});if(ok)await loadList();}}
  async function sendReview(){const p=review.value,id=expanded.value;if(!p||!p.reason.trim()||!statusByPlayer.value[id]?.some(g=>g.guardian_id===p.id))return;await run((t,s)=>props.service.requestReview(t,id,p.id,p.reason,s),data=>{if(data?.status!=='needs_review'||!uuid.test(data.id??''))throw Error('Invalid review receipt');review.value=null;notice.value='Association review requested. No guardian relationship was removed.';},{write:true});}
  async function copyLink(){const value=link.value;if(!value||!scope.value)return;try{await navigator.clipboard.writeText(value);if(link.value===value)notice.value='Invitation link copied.';}catch{notice.value='Copy the private link manually.';}}
  const invitationLabel=p=>{if(!listReady.value)return 'Refresh invitation status';const group=invites.value.filter(i=>i.players.some(c=>c.id===p.id));return group.length?group.map(i=>states[i.status]).join(' · '):cursor.value?'More invitations not loaded':'No invitation in current list';};
  return {expanded,query,open,selected,form,invites,cursor,listReady,statusByPlayer,busy,error,notice,link,linkRecipient,linkDelivery,review,confirmation,writeUncertain,scope,rows,visible,checked,linked,summaryReady,eligible,states,toggle,loadList,showPlayer,issue,ask,commit,sendReview,copyLink,invitationLabel};
 },
 template:`
 <component :is="embedded ? 'div' : 'details'" class="sdl-panel my-4 p-4 space-y-3" aria-label="Team Settings" @toggle="embedded ? undefined : toggle($event)">
  <summary v-if="!embedded" class="min-h-11 cursor-pointer py-2 text-lg font-bold">Team Settings</summary>
  <section v-if="open" aria-label="Player and Guardian Management" class="space-y-4">
   <div class="flex flex-wrap items-center justify-between gap-2"><div><h2 class="text-xl font-bold">Player &amp; Guardian Management</h2><p class="text-xs sdl-muted">Exact authorized team · invitations and family links</p></div><button type="button" class="sdl-secondary px-3 py-2 text-sm" :disabled="controller.loading.value||controller.writeBusy.value||controller.denied.value||!controller.teams.value.length" @click="controller.openRegistration();$emit('open-roster')">+ Add player</button></div>
   <div v-if="!scope" class="sdl-inset space-y-2.5 p-4">
    <p class="text-sm text-amber-300">Select a specific authorized team above before managing invitations.</p>
    <div v-if="controller.teams.value.length" class="flex flex-wrap gap-2">
     <button v-for="t in controller.teams.value" :key="t.id" type="button" @click="$emit('select-team', t.id)" class="sdl-primary px-3.5 py-2 text-xs font-bold">{{ t.name }}</button>
    </div>
   </div>
   <template v-else>
   <p role="status" class="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-sm text-amber-300">Staging test only. Use synthetic accounts. Use only synthetic accounts and private invitation links.</p>
   <div class="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Guardian invitation summary">
    <div class="sdl-inset p-3"><p class="text-xs sdl-muted">Players loaded</p><p class="text-2xl font-bold">{{rows.length}}</p><p v-if="controller.nextAfter.value" class="text-xs sdl-muted">More in roster</p></div>
    <div class="sdl-inset p-3"><p class="text-xs sdl-muted">With active linked guardians</p><p class="text-xl font-bold">{{summaryReady?linked:'—'}}</p><p class="text-xs sdl-muted">{{checked}} of {{rows.length}} checked</p></div>
    <div class="sdl-inset p-3"><p class="text-xs sdl-muted">Pending invitations</p><p class="text-xl font-bold">{{listReady&&!cursor?invites.filter(i=>i.status==='pending').length:'—'}}</p></div>
    <div class="sdl-inset p-3"><p class="text-xs sdl-muted">Without active linked guardians</p><p class="text-xl font-bold">{{summaryReady?rows.length-linked:'—'}}</p></div>
   </div>
   <label class="block text-sm font-semibold">Find an authorized player<input v-model="query" placeholder="Name or jersey" class="mt-1 w-full min-h-11 rounded-lg border border-slate-600 bg-slate-950 p-3"/></label>
   <p v-if="!visible.length" class="text-sm sdl-muted">No players available in the current roster view.</p>
   <article v-for="p in visible" :key="p.id" class="sdl-inset overflow-hidden">
    <div class="flex items-center gap-2 p-2"><input v-model="selected" type="checkbox" :value="p.id" :aria-label="'Select '+p.preferred_name" :disabled="busy||(!selected.includes(p.id)&&selected.length>=10)" class="h-5 w-5 shrink-0"/><button type="button" @click="showPlayer(p.id)" :disabled="busy" :aria-expanded="expanded===p.id" class="flex min-h-14 min-w-0 flex-1 items-center gap-3 p-2 text-left"><span class="grid h-11 w-11 shrink-0 place-content-center rounded-lg bg-blue-950 font-bold text-cyan-200">#{{p.jersey||'–'}}</span><span class="min-w-0 flex-1"><strong class="block break-words">{{p.preferred_name||'Player'}}</strong><small class="text-slate-400">{{invitationLabel(p)}}</small></span></button></div>
    <div v-if="expanded===p.id" class="space-y-3 border-t border-slate-700 p-3"><p class="text-sm font-semibold">Associated guardians</p>
     <p v-if="!statusByPlayer[p.id]" class="text-sm sdl-muted">Guardian status not available.</p><p v-else-if="!statusByPlayer[p.id].length" class="text-sm sdl-muted">No associated guardians returned for this player.</p>
     <div v-for="g in statusByPlayer[p.id]||[]" :key="g.guardian_id" class="sdl-panel p-3"><p class="font-semibold">{{g.name}}</p><p class="text-xs sdl-muted">{{g.relationship}} · {{g.status}}{{g.team_restricted?' · Team restricted':''}}</p><button type="button" :disabled="busy||writeUncertain" @click="review={id:g.guardian_id,reason:''}" class="sdl-secondary mt-2 px-3 py-2 text-sm">Request association review</button></div>
     <form v-if="review" @submit.prevent="sendReview" class="space-y-2"><label class="block text-sm">Review reason<textarea v-model="review.reason" required maxlength="500" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"></textarea></label><button type="submit" :disabled="busy||writeUncertain||!review.reason.trim()" class="sdl-primary px-3 py-2 text-sm">Submit review request</button><button type="button" @click="review=null" class="sdl-secondary ml-2 px-3 py-2">Cancel</button></form>
    </div>
   </article>
   <form @submit.prevent="issue" class="sdl-inset space-y-3 p-3"><h3 class="font-bold">New guardian invitation</h3><p class="text-sm sdl-muted">{{selected.length}} selected · Choose up to 10 players from this team.</p>
    <label class="block text-sm">Guardian name<input v-model="form.name" required maxlength="120" :disabled="busy" autocomplete="off" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3"/></label>
    <label class="block text-sm">Email address<input v-model="form.email" type="email" required maxlength="254" :disabled="busy" autocomplete="off" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3"/></label>
    <label class="block text-sm">Relationship<select v-model="form.relationship" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3"><option value="parent">Parent</option><option value="guardian">Legal guardian</option></select></label>
    <label class="block text-sm">Mobile number (optional, international)<input v-model="form.mobile" type="tel" placeholder="+852..." :disabled="busy" autocomplete="off" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-900 p-3"/></label>
    <button type="submit" :disabled="busy||writeUncertain||!eligible||!listReady||!form.name.trim()||!form.email.trim()" class="sdl-primary w-full px-3 py-3 font-semibold disabled:opacity-50">{{embedded?'Send invitation email':'Generate private invitation'}}</button>
   </form>
   <div v-if="link" class="sdl-panel space-y-2.5 p-3.5">
    <p v-if="linkDelivery==='accepted'" class="text-xs font-bold uppercase tracking-wider text-emerald-300">✓ Invitation email accepted for delivery</p>
    <p v-else-if="linkDelivery==='failed'" role="alert" class="rounded-lg border border-amber-500/50 bg-amber-950/30 p-2.5 text-xs font-semibold text-amber-200">Automatic email delivery failed. This invitation is active — copy the backup link below to send manually, or refresh invitations to resend (resending replaces this link).</p>
    <p class="text-sm font-semibold break-all">Private link for {{linkRecipient}}</p>
    <input :value="link" readonly aria-label="Private invitation link" class="w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-sm"/>
    <div class="flex flex-wrap gap-2">
     <button type="button" @click="copyLink" class="sdl-primary px-4 py-2 font-semibold">Copy link</button>
     <a :href="'https://wa.me/?text='+encodeURIComponent('Private Sideline Diary invitation. Sign in with your invited email: '+link)" target="_blank" rel="noopener noreferrer" class="sdl-secondary inline-flex items-center px-4 py-2 font-semibold">Share on WhatsApp</a>
    </div>
    <p class="text-xs sdl-muted">Copy before refreshing if needed; raw tokens are not returned in invitation history.</p>
   </div>
   <div class="flex flex-wrap items-center gap-2"><h3 class="mr-auto font-bold">Invitation history</h3><button type="button" @click="loadList()" :disabled="busy" class="sdl-secondary px-3 py-2 text-sm">Refresh invitations</button></div>
   <p v-if="!listReady" class="text-sm sdl-muted">Refresh to retrieve current invitation states.</p><p v-else-if="!invites.length" class="text-sm sdl-muted">No invitations returned for this team.</p>
   <article v-for="i in invites" :key="i.id" class="sdl-inset space-y-2 p-3 text-sm"><p class="font-bold break-words">{{i.name}} · {{states[i.status]}}</p><p class="break-all">{{i.email}}</p><p class="text-xs sdl-muted">{{i.players.map(p=>p.name).join(', ')}} · Expires {{i.expires_at}}</p><p v-if="i.dispute_reason" class="break-words">{{i.dispute_reason}}</p><p v-for="p in i.players.filter(p=>p.association_status)" :key="p.id" class="text-xs">{{p.name}} · Association {{p.association_status}}</p>
    <div v-if="i.status==='pending'" class="flex flex-wrap gap-2"><button type="button" @click="ask('rotate',i)" :disabled="busy||writeUncertain||!listReady" class="sdl-secondary px-3 py-2">{{embedded?'Resend invitation email':'Replace link / resend manually'}}</button><button type="button" @click="ask('revoke',i)" :disabled="busy||writeUncertain||!listReady" class="sdl-secondary px-3 py-2">Revoke pending</button></div>
    <button v-else-if="['expired','needs_review','requires_reissue'].includes(i.status)" type="button" @click="ask('revoke',i)" :disabled="busy||writeUncertain||!listReady" class="sdl-secondary px-3 py-2">Revoke before reissue</button>
   </article>
   <button v-if="cursor" type="button" @click="loadList(true)" :disabled="busy" class="sdl-secondary px-3 py-2">Load more invitations</button>
   <div v-if="confirmation" class="sdl-panel space-y-2 p-3" role="group" aria-label="Confirm invitation change"><p>{{confirmation.kind==='rotate'?(embedded?'Resend invitation email with a fresh link? The previous link stops working.':'Replace the link? The old token stops working.'):'Revoke this invitation? Existing guardian links will not be removed.'}}</p><button type="button" @click="commit" :disabled="busy" class="sdl-primary px-3 py-2">Confirm change</button><button type="button" @click="confirmation=null" class="sdl-secondary ml-2 px-3 py-2">Cancel</button></div>
   <p v-if="busy" role="status" class="text-sm">Working securely…</p><p v-if="error" role="alert" class="text-sm text-rose-300">{{error}}</p><p v-if="notice" role="status" class="text-sm text-emerald-300">{{notice}}</p>
   </template>
  </section>
 </component>`
};
 export const AccountFamilyPanel={
 name:'AccountFamilyPanel',
 props:{user:{type:Object,required:true},auth:{type:Object,default:null},players:{type:Array,default:()=>[]},links:{type:Array,default:()=>[]},loading:Boolean,canSwitchFamily:Boolean},
 emits:['switch-family'],
 setup(props){
  const relationship=p=>props.links.find(l=>l.athlete_id===p.athlete_id&&l.status==='verified')?.relationship||'Not recorded';
  const childSummary=p=>['#'+(p.jersey||'–'),p.team_name||p.position||'',relationship(p)].filter(Boolean).join(' · ');
  const emailVerified=Vue.computed(()=>Boolean(props.user.email_confirmed_at));
  const name=Vue.computed(()=>props.user.user_metadata?.full_name||props.user.user_metadata?.name||'Not available');const google=Vue.computed(()=>props.user.identities?.some(i=>i.provider==='google')?'Connected':'Not connected');async function managePassword(){if(!props.auth)return;props.auth.loginEmail.value=props.user.email||'';await props.auth.recoverPassword();}return {relationship,childSummary,emailVerified,name,google,managePassword};
 },
 template:`
 <div class="space-y-4" aria-label="Account and family management">
  <section class="sdl-panel space-y-3 p-4 sm:p-5" aria-label="My children">
   <h2 class="sdl-section-title">My children</h2>
   <p v-if="loading" role="status" class="text-sm sdl-muted">Loading available family profiles…</p>
   <div v-if="players.length" class="grid gap-2.5 sm:grid-cols-2">
    <article v-for="p in players" :key="p.id" class="sdl-inset flex items-center gap-3 p-3">
     <span aria-hidden="true" class="grid h-12 w-12 shrink-0 place-content-center overflow-hidden rounded-xl bg-blue-950 font-mono text-sm font-black text-cyan-200 shadow-sm">
      <img v-if="p.photo_url" :src="p.photo_url" alt="" class="h-full w-full object-cover object-top" referrerpolicy="no-referrer"/>
      <span v-else>#{{p.jersey||'–'}}</span>
     </span>
     <div class="min-w-0 flex-1"><p class="truncate font-bold">{{p.preferred_name||'Player'}}</p><p class="mt-0.5 truncate text-xs sdl-muted">{{childSummary(p)}}</p></div>
    </article>
   </div>
   <div v-if="!loading&&!players.length" class="space-y-2">
    <p class="text-sm sdl-muted">{{ canSwitchFamily ? 'Your verified family profiles are available in the Family workspace.' : 'No linked player profiles in this workspace.' }}</p>
    <button v-if="canSwitchFamily" type="button" @click="$emit('switch-family')" class="sdl-secondary px-3.5 py-2 text-xs font-semibold">Switch to Family workspace</button>
   </div>
   <p class="text-xs sdl-muted">Contact your Team Manager to add another child or request a family association correction.</p>
  </section>
  <section class="sdl-panel space-y-3 p-4 sm:p-5" aria-label="My account">
   <h2 class="sdl-section-title">Account details</h2>
   <dl class="grid gap-2.5 text-sm sm:grid-cols-2">
    <div class="sdl-inset p-3"><dt class="text-xs sdl-muted">Full name</dt><dd class="mt-1 font-semibold">{{name}}</dd></div>
    <div class="sdl-inset p-3"><dt class="text-xs sdl-muted">Google sign-in</dt><dd class="mt-1 font-semibold">{{google}}</dd></div>
   </dl>
   <div v-if="auth?.providerEnabled || auth?.authNotice.value || auth?.authError.value" class="flex flex-wrap items-center gap-2">
    <button v-if="auth?.providerEnabled" type="button" @click="managePassword" :disabled="auth.authBusy.value" class="sdl-secondary px-3 py-2 text-sm font-semibold">Reset / manage password</button>
    <p v-if="auth?.authNotice.value" role="status" class="text-sm text-emerald-200">{{auth.authNotice.value}}</p>
    <p v-if="auth?.authError.value" role="alert" class="text-sm text-rose-200">{{auth.authError.value}}</p>
   </div>
  </section>
 </div>`
};
