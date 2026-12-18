// CONSENT-02 candidate: mandatory legal acceptance and independent optional video intent.
// Actual activation is owned by the verified backend controller.
import {LegalDocumentReader} from './LegalDocumentReader.js';
import {LEGAL_CHECKBOXES} from '../js/legalDocuments.js';
function childInitials(fullName){
 const parts=String(fullName||'').trim().split(/\s+/).filter(Boolean);
 if(!parts.length)return 'PL';
 if(parts.length===1)return parts[0].slice(0,2).toUpperCase();
 return (parts[0][0]+parts[parts.length-1][0]).toUpperCase();
}
export const ParentOnboardingWizard={
 name:'ParentOnboardingWizard',components:{LegalDocumentReader},
 props:{accountEmail:{type:String,required:true},proposal:{type:Object,default:null},privacyNotice:{type:Object,default:null},currentLang:{type:String,default:'en'},activationAvailable:Boolean,busy:Boolean,error:{type:String,default:''}},
 emits:['complete','incorrect'],
 setup(props,{emit}){
  const step=Vue.ref(1),selected=Vue.ref([]),name=Vue.ref(''),country=Vue.ref('+852'),mobile=Vue.ref(''),language=Vue.ref('en'),guardian=Vue.ref(false),video=Vue.ref(false);
  const steps=['Verify your account','Confirm your children','Complete your account'];
  const verified=Vue.computed(()=>{const p=props.proposal;return !!(p?.status==='verified'&&typeof p.proposalId==='string'&&p.proposalId&&props.accountEmail&&typeof p.recipientEmail==='string'&&p.recipientEmail.trim().toLowerCase()===props.accountEmail.trim().toLowerCase()&&Array.isArray(p.children)&&p.children.length&&p.children.every(c=>typeof c.id==='string'&&c.id&&typeof c.name==='string'&&typeof c.relationship==='string')&&new Set(p.children.map(c=>c.id)).size===p.children.length);});
  const existing=Vue.computed(()=>verified.value&&props.proposal.existingProfile===true);
  const status=Vue.computed(()=>['invalid','expired','revoked','already_used','changed','notice_unavailable'].includes(props.proposal?.status)?props.proposal.status:'pending');
  const clubLabel=Vue.computed(()=>verified.value&&props.proposal?.club?.name?props.proposal.club.name:'Invite Only');
  const confirmedChildren=Vue.computed(()=>verified.value?props.proposal.children.filter(c=>selected.value.includes(c.id)):[]);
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
  return {wording:LEGAL_CHECKBOXES,steps,initials:childInitials,clubLabel,confirmedChildren,step,selected,name,country,mobile,language,guardian,video,verified,existing,status,correctSelection,profileValid,next,back,complete};
 },
 template:`
 <div class="sd-onboarding-modern sd-onboarding-card sd-dark-region rounded-2xl lg:rounded-3xl overflow-hidden lg:grid lg:grid-cols-12" aria-label="Parent onboarding wizard">
  <aside class="hidden lg:flex lg:col-span-4 sd-onboarding-rail flex-col justify-between border-r p-8">
   <div>
    <p class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8ad66b]">FAMILY ONBOARDING</p>
    <h2 class="mt-2 text-2xl font-extrabold tracking-tight text-white leading-snug">Welcome to Sideline Diary</h2>
    <p class="mt-1.5 text-sm text-slate-400">{{verified&&proposal?.club?.name?proposal.club.name:'Private club invitation'}}</p>
    <ol class="mt-8 space-y-5" aria-label="Parent onboarding progress">
     <li v-for="(title,i) in steps" :key="title" :aria-current="step===i+1?'step':undefined" class="flex items-start gap-3">
      <span aria-hidden="true" :class="step>i+1?'sd-step-dot-done':step===i+1?'sd-step-dot-active':'sd-step-dot-idle'" class="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold transition-colors">
       <svg v-if="step>i+1" class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.25-3.27a1 1 0 1 1 1.42-1.41l2.54 2.556 6.54-6.584a1 1 0 0 1 1.414-.006Z" clip-rule="evenodd"/></svg>
       <span v-else>{{i+1}}</span>
      </span>
      <span class="min-w-0 pt-0.5">
       <span :class="step===i+1?'font-bold text-white':step>i+1?'font-medium text-slate-200':'text-slate-400'" class="block text-sm leading-snug">{{title}}</span>
       <span v-if="existing&&i===2" class="mt-0.5 block text-[11px] text-slate-400">Existing account</span>
      </span>
     </li>
    </ol>
   </div>
   <p class="text-xs leading-relaxed text-slate-400">{{step===1?'Public registration is not available. Only invited parents and guardians can join.':'You can review legal documents or update video sharing settings anytime from Me.'}}</p>
  </aside>

  <div class="lg:col-span-8 p-5 sm:p-7 lg:p-9 space-y-5">
   <div class="lg:hidden space-y-2.5">
    <div class="flex items-center justify-between gap-2">
     <span class="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8ad66b]">STEP {{step}} OF 3</span>
     <span class="text-xs font-medium text-slate-400 truncate max-w-[60%]">{{clubLabel}}</span>
    </div>
    <div class="grid grid-cols-3 gap-2" role="progressbar" :aria-valuenow="step" aria-valuemin="1" aria-valuemax="3" aria-label="Onboarding progress">
     <span v-for="n in 3" :key="n" :class="step>=n?'bg-[#72c75a]':'bg-white/15'" class="h-1.5 rounded-full transition-colors"></span>
    </div>
   </div>

   <div v-if="step===1" class="space-y-4">
    <div>
     <h3 class="text-xl sm:text-2xl font-extrabold tracking-tight text-white">Verify your account</h3>
     <p class="mt-1 text-xs sm:text-sm text-slate-300/90">Confirm your signed-in account matches your verified club invitation.</p>
    </div>
    <div class="sd-onboarding-inset p-4 flex items-center justify-between gap-3">
     <div class="min-w-0">
      <p class="text-[10px] font-bold uppercase tracking-[0.12em] text-slate-400">Signed-in email</p>
      <p class="mt-1 text-sm font-semibold text-white break-all">{{accountEmail}}</p>
     </div>
     <span v-if="verified" class="sd-verified-pill inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold">
      <svg class="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden="true"><path fill-rule="evenodd" d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.25-3.27a1 1 0 1 1 1.42-1.41l2.54 2.556 6.54-6.584a1 1 0 0 1 1.414-.006Z" clip-rule="evenodd"/></svg>
      Verified
     </span>
    </div>
    <p v-if="verified" class="text-xs sm:text-sm text-[#8ad66b]">The invitation recipient has been verified.</p>
    <p v-else role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3.5 text-xs sm:text-sm leading-relaxed text-amber-200">{{{invalid:'This invitation is invalid.',expired:'This invitation has expired.',revoked:'This invitation was revoked.',already_used:'This invitation has already been used.',changed:'This invitation changed or was already used.',notice_unavailable:'The approved privacy notice is not installed or onboarding is temporarily unavailable.',pending:'Checking your verified invitation.'}[status]}} No child has been linked by this screen. Contact your Team Manager if a new invitation is required.</p>
    <div class="pt-2 flex flex-col sm:flex-row sm:justify-end">
     <button type="button" @click="next" :disabled="!verified||busy" class="sd-onboard-primary w-full sm:w-auto px-6 py-3 text-sm transition-colors disabled:opacity-50">Confirm your children</button>
    </div>
   </div>

   <template v-if="verified">
    <div v-if="step===2" class="space-y-4">
     <div>
      <h3 class="text-xl sm:text-2xl font-extrabold tracking-tight text-white">Confirm your children</h3>
      <p class="mt-1 text-xs sm:text-sm text-slate-300/90">Confirm all proposed associations. Only players from your verified invitation appear here.</p>
     </div>
     <p v-if="proposal.club" class="inline-flex items-center rounded-full border border-white/12 bg-white/5 px-3 py-1 text-xs font-semibold text-slate-200">Club: {{proposal.club.name}}</p>
     <div class="grid gap-3 sm:grid-cols-2">
      <label v-for="child in proposal.children" :key="child.id" :class="selected.includes(child.id)?'sd-child-selected':''" class="sd-onboarding-child flex min-h-16 cursor-pointer items-center gap-3 p-3.5">
       <input v-model="selected" type="checkbox" :value="child.id" :disabled="busy" class="h-5 w-5 shrink-0 rounded"/>
       <span aria-hidden="true" class="sd-child-initials flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-xs font-extrabold tracking-wide">{{initials(child.name)}}</span>
       <span class="min-w-0 flex-1">
        <strong class="block text-sm font-bold text-white break-words">{{child.name}}</strong>
        <small class="block text-xs text-slate-400 break-words">{{child.team||'Team not provided'}} · #{{child.jersey||'–'}} · {{child.relationship}}</small>
       </span>
      </label>
     </div>
     <div>
      <button type="button" :disabled="busy" @click="$emit('incorrect')" class="sd-onboard-link text-left text-xs font-semibold transition-colors disabled:opacity-50">Incorrect or missing child? Request correction</button>
     </div>
     <label class="sd-onboarding-inset flex cursor-pointer items-start gap-3 p-3.5 text-sm">
      <input type="checkbox" v-model="guardian" :disabled="busy" class="mt-0.5 h-5 w-5 shrink-0 rounded"/>
      <span class="min-w-0">
       <span class="block font-medium text-white leading-snug" lang="en">{{wording.guardian.en}}</span>
       <span class="mt-1 block text-xs text-slate-400 leading-snug" lang="zh-Hant">{{wording.guardian.zh}}</span>
      </span>
     </label>
     <section class="sd-onboarding-inset space-y-2.5 p-3.5" aria-label="Optional Clubhouse video sharing">
      <h4 class="text-xs font-bold uppercase tracking-[0.1em] text-slate-300">Team video sharing (optional)</h4>
      <label v-if="proposal.club" class="flex cursor-pointer items-start gap-3 text-sm">
       <input type="checkbox" v-model="video" :disabled="busy||!activationAvailable||!correctSelection" class="mt-0.5 h-5 w-5 shrink-0 rounded"/>
       <span class="min-w-0">
        <span class="block text-slate-100 leading-snug" lang="en">{{wording.video.en}}</span>
        <span class="mt-1 block text-xs text-slate-400 leading-snug" lang="zh-Hant">{{wording.video.zh}}</span>
       </span>
      </label>
      <p v-else class="text-xs text-slate-400">Club scope unavailable; sharing permission cannot be granted.</p>
      <p class="text-[11px] leading-relaxed text-slate-400">Private team viewing and authorized downloading only, for private sporting and learning use. No automatic publication, statistics sharing, recording permission or public distribution.</p>
     </section>
     <details v-if="privacyNotice" class="sd-onboarding-inset p-3.5">
      <summary class="cursor-pointer text-xs font-semibold text-slate-200 select-none">Review legal documents / 閱覽法律文件</summary>
      <legal-document-reader class="mt-3" :notice="privacyNotice" :current-lang="currentLang"></legal-document-reader>
     </details>
     <div class="flex items-center justify-between gap-3 pt-1">
      <button type="button" @click="back" :disabled="busy" class="sd-onboard-secondary px-5 py-3 text-sm transition-colors disabled:opacity-50">Back</button>
      <button type="button" @click="next" :disabled="busy||!correctSelection||!guardian" class="sd-onboard-primary flex-1 sm:flex-none sm:min-w-[160px] px-6 py-3 text-sm transition-colors disabled:opacity-50">Continue</button>
     </div>
    </div>

    <div v-if="step===3" class="space-y-4">
     <div class="flex items-start gap-3">
      <span aria-hidden="true" class="sd-verified-pill mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full">
       <svg class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M16.704 5.29a1 1 0 0 1 .006 1.414l-7.25 7.3a1 1 0 0 1-1.42 0l-3.25-3.27a1 1 0 1 1 1.42-1.41l2.54 2.556 6.54-6.584a1 1 0 0 1 1.414-.006Z" clip-rule="evenodd"/></svg>
      </span>
      <div>
       <h3 class="text-xl sm:text-2xl font-extrabold tracking-tight text-white">{{proposal.existingProfile?'Review account details':'Complete your account'}}</h3>
       <p class="mt-0.5 text-xs sm:text-sm text-slate-300/90">{{proposal.existingProfile?'Confirm your name and language for the onboarding receipt. Your existing profile, linked children and roles are preserved.':'Review your confirmed players and complete your family profile.'}}</p>
      </div>
     </div>
     <div class="sd-onboarding-inset p-3.5 space-y-2.5">
      <p class="text-[10px] font-bold uppercase tracking-[0.14em] text-slate-400">Linked players</p>
      <div class="grid gap-2 sm:grid-cols-2">
       <div v-for="child in confirmedChildren" :key="child.id" class="flex items-center justify-between gap-2.5 rounded-xl border border-white/10 bg-[#0d2133]/70 px-3 py-2.5">
        <div class="flex items-center gap-2.5 min-w-0">
         <span aria-hidden="true" class="sd-child-initials flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[11px] font-extrabold">{{initials(child.name)}}</span>
         <div class="min-w-0">
          <p class="text-xs font-bold text-white truncate">{{child.name}}</p>
          <p class="text-[11px] text-slate-400 truncate">{{child.team||'Team'}} · #{{child.jersey||'–'}}</p>
         </div>
        </div>
        <span class="shrink-0 text-[11px] font-bold text-[#8ad66b]">Confirmed</span>
       </div>
      </div>
     </div>
     <div class="grid gap-4 sm:grid-cols-2">
      <label class="block text-xs font-bold uppercase tracking-[0.1em] text-slate-300">Full name<input v-model="name" maxlength="120" autocomplete="name" :disabled="busy" placeholder="Your full name" class="mt-1.5 block w-full px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"/></label>
      <label class="block text-xs font-bold uppercase tracking-[0.1em] text-slate-300">Preferred language<select v-model="language" :disabled="busy" class="mt-1.5 block w-full px-3.5 py-2.5 text-sm font-normal normal-case tracking-normal"><option value="en">English</option><option value="zh">繁體中文</option><option value="ja">日本語</option></select></label>
     </div>
     <div class="sd-onboarding-inset px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs">
      <span class="text-slate-400">Verified email: <strong class="text-white break-all">{{accountEmail}}</strong></span>
      <span class="sd-verified-pill shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold">Verified</span>
     </div>
     <details v-if="!proposal.existingProfile" class="sd-onboarding-inset p-3.5">
      <summary class="cursor-pointer py-1 text-xs font-semibold text-slate-200 select-none">Mobile and additional account options</summary>
      <div class="mt-3 grid gap-3 sm:grid-cols-3">
       <label class="block text-xs font-semibold text-slate-300">Country code<select v-model="country" :disabled="busy" class="mt-1.5 block w-full px-3 py-2.5 text-sm font-normal"><option v-for="code in ['+852','+86','+853','+65','+81','+886','+44','+1','+61','+64','+82','+60','+66','+91','+33','+49']" :key="code">{{code}}</option></select></label>
       <label class="block text-xs font-semibold text-slate-300 sm:col-span-2">Optional mobile number<input type="tel" v-model="mobile" maxlength="18" autocomplete="tel-national" :disabled="busy" class="mt-1.5 block w-full px-3 py-2.5 text-sm font-normal"/></label>
      </div>
      <p class="mt-2 text-[11px] text-slate-400">Unverified. Not available for login.</p>
      <div class="mt-3 flex flex-wrap gap-2">
       <button type="button" disabled class="sd-onboard-secondary px-3 py-2 text-xs opacity-60">Create optional password · unavailable</button>
       <button type="button" disabled class="sd-onboard-secondary px-3 py-2 text-xs opacity-60">Connect Google · unavailable</button>
      </div>
     </details>
     <p class="text-xs text-slate-400">Legal acceptance recorded. Optional video permission: <strong class="text-slate-200">{{video&&proposal.club?'Requested':'Not requested'}}</strong>.</p>
     <div class="flex items-center justify-between gap-3 pt-1">
      <button type="button" @click="back" :disabled="busy" class="sd-onboard-secondary px-5 py-3 text-sm transition-colors disabled:opacity-50">Back</button>
      <button type="button" @click="complete" :disabled="busy||!activationAvailable||!guardian||!correctSelection||!profileValid" class="sd-onboard-primary flex-1 sm:flex-none px-6 py-3 text-sm transition-colors disabled:opacity-50">{{busy?'Verifying…':'Complete and return to Home'}}</button>
     </div>
    </div>
   </template>

   <p v-if="error" role="alert" class="rounded-xl border border-rose-500/45 bg-rose-950/35 px-3.5 py-2.5 text-xs sm:text-sm text-rose-200">{{error}}</p>
  </div>
 </div>`
};
