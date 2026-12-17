// CONSENT-02 candidate: mandatory legal acceptance and independent optional video intent.
// Actual activation is owned by the verified backend controller.
import {LegalDocumentReader} from './LegalDocumentReader.js';
import {CLUBHOUSE_VIEW_BACKEND_ACCEPTED} from '../js/clubhouseMvpPolicy.js';
import {LEGAL_CHECKBOXES} from '../js/legalDocuments.js';
export const ParentOnboardingWizard={
 name:'ParentOnboardingWizard',components:{LegalDocumentReader},
 props:{accountEmail:{type:String,required:true},proposal:{type:Object,default:null},privacyNotice:{type:Object,default:null},currentLang:{type:String,default:'en'},activationAvailable:Boolean,busy:Boolean,error:{type:String,default:''}},
 emits:['complete','incorrect'],
 setup(props,{emit}){
  const step=Vue.ref(1),selected=Vue.ref([]),name=Vue.ref(''),country=Vue.ref('+852'),mobile=Vue.ref(''),language=Vue.ref('en'),guardian=Vue.ref(false),video=Vue.ref(false);
  const verified=Vue.computed(()=>{const p=props.proposal;return !!(p?.status==='verified'&&typeof p.proposalId==='string'&&p.proposalId&&props.accountEmail&&typeof p.recipientEmail==='string'&&p.recipientEmail.trim().toLowerCase()===props.accountEmail.trim().toLowerCase()&&Array.isArray(p.children)&&p.children.length&&p.children.every(c=>typeof c.id==='string'&&c.id&&typeof c.name==='string'&&typeof c.relationship==='string')&&new Set(p.children.map(c=>c.id)).size===p.children.length);});
  const existing=Vue.computed(()=>verified.value&&props.proposal.existingProfile===true);
  const status=Vue.computed(()=>['invalid','expired','revoked','already_used','changed','notice_unavailable'].includes(props.proposal?.status)?props.proposal.status:'pending');
  const reset=()=>{step.value=1;selected.value=[];name.value=props.proposal?.status==='verified'&&!props.proposal.existingProfile?String(props.proposal.suggestedName||''):'';country.value='+852';mobile.value='';language.value='en';guardian.value=false;video.value=false;};
  Vue.watch([()=>props.accountEmail,()=>props.proposal],reset,{flush:'sync'});
  Vue.watch(verified,ok=>{if(!ok)reset();},{flush:'sync'});
  const correctSelection=Vue.computed(()=>verified.value&&selected.value.length===props.proposal.children.length&&props.proposal.children.every(c=>selected.value.includes(c.id)));
  const profileValid=Vue.computed(()=>!!name.value.trim()&&name.value.trim().length<=120&&(!mobile.value.trim()||/^\+[1-9][0-9]{7,14}$/.test(country.value+mobile.value.replace(/\D/g,''))));
  Vue.watch(correctSelection,ok=>{if(!ok)video.value=false;},{flush:'sync'});
  function next(){if(props.busy||!verified.value)return;if(step.value===1)step.value=2;else if(step.value===2&&correctSelection.value&&guardian.value)step.value=3;}
  function back(){if(props.busy)return;if(step.value>1)step.value--;}
  function complete(){
   if(props.busy||!props.activationAvailable||!correctSelection.value||!profileValid.value||!guardian.value||step.value!==3)return;
   emit('complete',{proposalId:props.proposal.proposalId,confirmedPlayerIds:[...selected.value],profile:{fullName:name.value.trim(),mobile:mobile.value.trim()?country.value+mobile.value.replace(/\D/g,''):null,preferredLanguage:language.value},guardianConfirmed:true,video:!!props.proposal.club&&video.value});
  }
  return {viewingAvailable:CLUBHOUSE_VIEW_BACKEND_ACCEPTED,wording:LEGAL_CHECKBOXES,step,selected,name,country,mobile,language,guardian,video,verified,existing,status,correctSelection,profileValid,next,back,complete};
 },
 template:`
 <div class="space-y-4" aria-label="Parent onboarding wizard">
  <ol class="grid grid-cols-3 gap-2" aria-label="Parent onboarding progress"><li v-for="(title,i) in ['Verify your account','Confirm your children','Complete your account']" :key="title" :aria-current="step===i+1?'step':undefined" class="sdl-inset p-3 text-xs font-semibold"><span class="mb-1 block text-emerald-300">Step {{i+1}}</span>{{title}}<span v-if="existing&&i===2" class="block text-slate-400">Existing account</span></li></ol>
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
    <p v-if="proposal.club" class="text-sm font-semibold">Club: {{proposal.club.name}}</p><label class="sdl-inset flex gap-3 p-3 text-sm"><input type="checkbox" v-model="guardian" :disabled="busy" class="h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.guardian.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.guardian.zh}}</span></span></label><section class="sdl-inset space-y-2 p-3" aria-label="Optional Clubhouse video sharing"><h4 class="font-bold">Team video sharing (optional)</h4><label v-if="proposal.club" class="flex gap-3 text-sm"><input type="checkbox" v-model="video"  :disabled="busy||!activationAvailable||!correctSelection||!viewingAvailable" class="h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.video.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.video.zh}}</span></span></label><p v-else class="text-sm sdl-muted">Club scope unavailable; sharing permission cannot be granted.</p><p v-if="!viewingAvailable" class="text-sm text-amber-300">Video sharing permission is held pending signed synthetic acceptance. / 影片分享授權須待測試核實後才開放。</p><p class="text-xs sdl-muted">Private team viewing and authorized downloading only, for private sporting and learning use. No automatic publication, statistics sharing, recording permission or public distribution.</p></section><details v-if="privacyNotice" class="sdl-inset p-3"><summary class="cursor-pointer font-semibold text-sm">Review legal documents / 閱覽法律文件</summary><legal-document-reader class="mt-3" :notice="privacyNotice" :current-lang="currentLang"></legal-document-reader></details>
    <button type="button" :disabled="busy" @click="$emit('incorrect')" class="sdl-secondary w-full px-3 py-2 text-sm">Incorrect or missing child? Request correction</button>
    <button type="button" @click="next" :disabled="busy||!correctSelection||!guardian" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">Continue</button>
   </div>
   <div v-if="step===3" class="space-y-3">
    <h3 class="text-lg font-bold">3. {{proposal.existingProfile?'Review account details':'Complete your account'}}</h3><p v-if="proposal.existingProfile" class="text-sm sdl-muted">Confirm your name and language for the onboarding receipt. Your existing profile, linked children and roles are preserved.</p>
    <label class="block text-sm font-semibold">Full name<input v-model="name" maxlength="120" autocomplete="name" :disabled="busy" class="mt-1 block w-full rounded-lg border border-slate-600 bg-slate-950 p-3"/></label>
    <p class="text-sm">Verified email: <strong class="break-all">{{accountEmail}}</strong></p>
    <details v-if="!proposal.existingProfile" class="sdl-inset p-3"><summary class="cursor-pointer py-2 font-semibold">Mobile and additional account options</summary><label class="mt-2 block text-sm">Country code<select v-model="country" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"><option v-for="code in ['+852','+86','+853','+65','+81','+886','+44','+1','+61','+64','+82','+60','+66','+91','+33','+49']" :key="code">{{code}}</option></select></label><label class="mt-2 block text-sm">Optional mobile number<input type="tel" v-model="mobile" maxlength="18" autocomplete="tel-national" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"/></label><p class="mt-1 text-xs sdl-muted">Unverified. Not available for login.</p><button type="button" disabled class="sdl-secondary mt-3 px-3 py-2 text-sm opacity-60">Create optional password · unavailable</button><button type="button" disabled class="sdl-secondary mt-2 px-3 py-2 text-sm opacity-60">Connect Google · unavailable</button></details>
    <label class="block text-sm">Preferred language<select v-model="language" :disabled="busy" class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"><option value="en">English</option><option value="zh">繁體中文</option><option value="ja">日本語</option></select></label>
    <p class="text-xs sdl-muted">Legal acceptance recorded. Optional video permission: {{video&&proposal.club?'Requested':'Not requested'}}.</p><button type="button" @click="complete" :disabled="busy||!activationAvailable||!guardian||!correctSelection||!profileValid" class="sdl-primary w-full px-4 py-3 disabled:opacity-50">{{busy?'Verifying…':'Complete and return to Home'}}</button>
   </div>
   <button v-if="step>1" type="button" @click="back" :disabled="busy" class="sdl-secondary px-4 py-2 text-sm">Back</button>
  </template>
  <p v-if="error" role="alert" class="text-sm text-rose-200">{{error}}</p>
 </div>`
};
