// CONSENT-02 candidate: mandatory legal acceptance and independent optional video intent.
// Actual activation is owned by the verified backend controller.
export const ParentOnboardingWizard={
 name:'ParentOnboardingWizard',
 props:{accountEmail:{type:String,required:true},proposal:{type:Object,default:null},privacyNotice:{type:Object,default:null},legalBundle:{type:Object,default:null},videoOptions:{type:Array,default:()=>[]},videoPolicy:{type:Object,default:null},activationAvailable:Boolean,busy:Boolean,error:{type:String,default:''}},
 emits:['complete','incorrect'],
 setup(props,{emit}){
  const step=Vue.ref(1),selected=Vue.ref([]),name=Vue.ref(''),country=Vue.ref('+852'),mobile=Vue.ref(''),language=Vue.ref('en'),guardian=Vue.ref(false),privacy=Vue.ref(false),terms=Vue.ref(false),videoSelected=Vue.ref([]);
  const verified=Vue.computed(()=>{const p=props.proposal;return !!(p?.status==='verified'&&typeof p.proposalId==='string'&&p.proposalId&&props.accountEmail&&typeof p.recipientEmail==='string'&&p.recipientEmail.trim().toLowerCase()===props.accountEmail.trim().toLowerCase()&&Array.isArray(p.children)&&p.children.length&&p.children.every(c=>typeof c.id==='string'&&c.id&&typeof c.name==='string'&&typeof c.relationship==='string')&&new Set(p.children.map(c=>c.id)).size===p.children.length);});
  const existing=Vue.computed(()=>verified.value&&props.proposal.existingAccount===true);
  const status=Vue.computed(()=>['invalid','expired','revoked','already_used','changed','notice_unavailable'].includes(props.proposal?.status)?props.proposal.status:'pending');
  const noticeReady=Vue.computed(()=>props.legalBundle?.version==='1.1'&&props.legalBundle.noticeVersion===props.privacyNotice?.version&&props.legalBundle.noticeDigest===props.privacyNotice?.digest&&!!props.legalBundle.terms?.text&&!!props.legalBundle.privacy?.text&&!!props.legalBundle.guardianDeclaration);
  const availableVideoOptions=Vue.computed(()=>props.videoPolicy?.version==='sdl004-clubhouse-view-download-v2'?props.videoOptions.filter(o=>selected.value.includes(o.playerId)):[]);
  const reset=()=>{step.value=1;selected.value=[];name.value=props.proposal?.status==='verified'&&!props.proposal.existingProfile?String(props.proposal.suggestedName||''):'';country.value='+852';mobile.value='';language.value='en';guardian.value=false;privacy.value=false;terms.value=false;videoSelected.value=[];};
  Vue.watch([()=>props.accountEmail,()=>props.proposal,()=>props.legalBundle,()=>props.videoPolicy,()=>props.videoOptions],reset,{flush:'sync'});
  Vue.watch(verified,ok=>{if(!ok)reset();},{flush:'sync'});
  const correctSelection=Vue.computed(()=>verified.value&&selected.value.length===props.proposal.children.length&&props.proposal.children.every(c=>selected.value.includes(c.id)));
  const profileValid=Vue.computed(()=>existing.value||!!name.value.trim()&&name.value.trim().length<=120&&(!mobile.value.trim()||/^\+[1-9][0-9]{7,14}$/.test(country.value+mobile.value.replace(/\D/g,''))));
  function next(){if(props.busy||!verified.value)return;if(step.value===1)step.value=2;else if(step.value===2&&correctSelection.value)step.value=existing.value?4:3;else if(step.value===3&&profileValid.value)step.value=4;}
  function back(){if(props.busy)return;if(step.value===4)step.value=existing.value?2:3;else if(step.value>1)step.value--;}
  function complete(){
   if(props.busy||!props.activationAvailable||!correctSelection.value||!profileValid.value||!noticeReady.value||!guardian.value||!privacy.value||!terms.value||step.value!==4)return;
   emit('complete',{proposalId:props.proposal.proposalId,confirmedPlayerIds:[...selected.value],profile:existing.value?null:{fullName:name.value.trim(),mobile:mobile.value.trim()?country.value+mobile.value.replace(/\D/g,''):null,preferredLanguage:language.value},privacyNoticeVersion:props.privacyNotice.version,legalBundleVersion:props.legalBundle.version,termsAccepted:true,guardianConfirmed:true,privacyAcknowledged:true,videoSharingPlayerIds:availableVideoOptions.value.filter(o=>videoSelected.value.includes(o.playerId)).map(o=>o.playerId),videoSharingPolicyVersion:props.videoPolicy?.version||null});
  }
  return {step,selected,name,country,mobile,language,guardian,privacy,terms,videoSelected,availableVideoOptions,verified,existing,status,noticeReady,correctSelection,profileValid,next,back,complete};
 },
 template:`
 <div class="space-y-4" aria-label="Parent onboarding wizard">
  <ol class="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Parent onboarding progress"><li v-for="(title,i) in ['Verify your account','Confirm your children','Complete your account','Privacy and confirmation']" :key="title" :aria-current="step===i+1?'step':undefined" class="sdl-inset p-3 text-xs font-semibold"><span class="mb-1 block text-emerald-300">Step {{i+1}}</span>{{title}}<span v-if="existing&&i===2" class="block text-slate-400">Existing account</span></li></ol>
  <div v-if="step===1" class="space-y-3 sdl-inset p-4">
   <h3 class="text-lg font-bold">1. Verify your account</h3><p class="text-sm">Signed in as <strong class="break-all">{{accountEmail}}</strong>.</p>
   <p v-if="verified" class="text-sm text-emerald-300">The invitation recipient has been verified.</p>
   <p v-else role="status" class="rounded-lg border border-amber-600/40 bg-amber-950/20 p-3 text-sm text-amber-300">{{{invalid:'This invitation is invalid.',expired:'This invitation has expired.',revoked:'This invitation was revoked.',already_used:'This invitation has already been used.',changed:'This invitation changed or was already used.',notice_unavailable:'The approved privacy notice is not installed or onboarding is temporarily unavailable.',pending:'Checking your verified invitation.'}[status]}} No child has been linked by this screen. Contact your Team Manager if a new invitation is required.</p>
   <button type="button" @click="next" :disabled="!verified||busy" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">Confirm your children</button>
  </div>
  <template v-if="verified">
   <div v-if="step===2" class="space-y-3">
    <h3 class="text-lg font-bold">2. Confirm your children</h3><p class="text-sm sdl-muted">Confirm all proposed associations. Only players from your verified invitation appear here.</p>
    <label v-for="child in proposal.children" :key="child.id" class="sdl-inset flex min-h-16 items-center gap-3 p-3"><input v-model="selected" type="checkbox" :value="child.id" :disabled="busy" class="h-5 w-5 shrink-0"/><span class="min-w-0"><strong class="block break-words">{{child.name}}</strong><small class="sdl-muted">{{child.team||'Team not provided'}} · #{{child.jersey||'–'}} · {{child.relationship}}</small></span></label>
    <button type="button" :disabled="busy" @click="$emit('incorrect')" class="sdl-secondary w-full px-3 py-2 text-sm">Incorrect or missing child? Request correction</button>
    <button type="button" @click="next" :disabled="busy||!correctSelection" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">Continue</button>
   </div>
   <div v-if="step===3&&!existing" class="space-y-3">
    <h3 class="text-lg font-bold">3. {{proposal.existingProfile?'Review account details':'Complete your account'}}</h3><p v-if="proposal.existingProfile" class="text-sm sdl-muted">Confirm your name and language for the onboarding receipt. Your existing profile, linked children and roles are preserved.</p>
    <label class="block text-sm font-semibold">Full name<input v-model="name" maxlength="120" autocomplete="name" :disabled="busy" class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3"/></label>
    <p class="text-sm">Verified email: <strong class="break-all">{{accountEmail}}</strong></p>
    <details v-if="!proposal.existingProfile" class="sdl-inset p-3"><summary class="cursor-pointer py-2 font-semibold">Mobile and additional account options</summary><label class="mt-2 block text-sm">Country code<select v-model="country" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"><option v-for="code in ['+852','+86','+853','+65','+81','+886','+44','+1','+61','+64','+82','+60','+66','+91','+33','+49']" :key="code">{{code}}</option></select></label><label class="mt-2 block text-sm">Optional mobile number<input type="tel" v-model="mobile" maxlength="18" autocomplete="tel-national" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"/></label><p class="mt-1 text-xs sdl-muted">Unverified. Not available for login.</p><button type="button" disabled class="sdl-secondary mt-3 px-3 py-2 text-sm opacity-60">Create optional password · unavailable</button><button type="button" disabled class="sdl-secondary mt-2 px-3 py-2 text-sm opacity-60">Connect Google · unavailable</button></details>
    <label class="block text-sm">Preferred language<select v-model="language" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"><option value="en">English</option><option value="zh">繁體中文</option><option value="ja">日本語</option></select></label>
    <button type="button" @click="next" :disabled="busy||!profileValid" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">Continue</button>
   </div>
   <div v-if="step===4" class="space-y-3">
    <h3 class="text-lg font-bold">4. Privacy and confirmation</h3>
    <p v-if="existing" class="text-sm sdl-muted">Your existing account details and linked children will be preserved.</p>
    <template v-if="noticeReady"><details class="sdl-inset p-3"><summary class="cursor-pointer py-2 font-semibold">Terms of Service · v{{legalBundle.terms.version}}</summary><p class="whitespace-pre-wrap break-words text-sm">{{legalBundle.terms.text}}</p></details><details class="sdl-inset p-3"><summary class="cursor-pointer py-2 font-semibold">Privacy Policy · v{{legalBundle.privacy.version}}</summary><p class="whitespace-pre-wrap break-words text-sm">{{legalBundle.privacy.text}}</p></details><label class="flex gap-3 text-sm"><input type="checkbox" v-model="terms" :disabled="busy" class="h-5 w-5 shrink-0"/>I accept the Terms of Service.</label><p class="whitespace-pre-wrap text-sm sdl-muted">{{legalBundle.guardianDeclaration}}</p></template><p v-else role="status" class="text-sm text-amber-300">Approved Terms and Privacy Policy v1.1 are not available. Registration is disabled.</p>
    <label class="flex gap-3 text-sm"><input type="checkbox" v-model="guardian" :disabled="busy" class="h-5 w-5 shrink-0"/>I confirm the proposed guardian relationships are correct.</label>
    <label class="flex gap-3 text-sm"><input type="checkbox" v-model="privacy" :disabled="busy||!noticeReady" class="h-5 w-5 shrink-0"/>I accept the Privacy Policy.</label>
    <section class="sdl-inset space-y-3 p-3" aria-label="Optional Clubhouse video sharing"><h4 class="font-bold">Team video sharing (optional)</h4><p class="text-sm sdl-muted">Your account does not depend on this choice. Nothing is published by selecting it. Statistics sharing and public distribution are not authorized.</p><template v-if="noticeReady&&availableVideoOptions.length"><p class="text-sm whitespace-pre-wrap break-words">{{videoPolicy.text}}</p><label v-for="option in availableVideoOptions" :key="option.playerId" class="sdl-panel flex gap-3 p-3 text-sm"><input type="checkbox" v-model="videoSelected" :value="option.playerId" :disabled="busy||!activationAvailable" class="h-5 w-5 shrink-0"/><span><strong class="block">{{option.playerName}} · {{option.organizationName}}</strong>I choose optional standing permission for approved, explicitly published private Clubhouse videos to be viewed and downloaded by authorized current team members within this club.</span></label><p class="text-xs sdl-muted">Permission applies only after verified association and an accepted server receipt. Withdraw anytime in Me → Video Sharing Settings. Previously delivered copies cannot be recalled.</p></template><p v-else class="text-sm sdl-muted">Optional permission is unavailable until the verified club scope and approved disclosure are supplied. You can leave it off.</p></section>
    <button type="button" @click="complete" :disabled="busy||!activationAvailable||!noticeReady||!guardian||!privacy||!terms||!correctSelection||!profileValid" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">{{busy?'Verifying…':'Complete and return to Home'}}</button>
    <p v-if="!activationAvailable" class="text-xs sdl-muted">Registration is on hold pending legal and backend acceptance.</p>
   </div>
   <button v-if="step>1" type="button" @click="back" :disabled="busy" class="sdl-secondary px-4 py-2 text-sm">Back</button>
  </template>
  <p v-if="error" role="alert" class="text-sm text-rose-200">{{error}}</p>
 </div>`
};
