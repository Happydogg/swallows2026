// No legal draft embedded; only current server-returned bundle rendered as text.
import {EMAIL_OTP_MAX_LENGTH,isEmailOtp} from '../js/onboardingConsent02.js';
import {LegalDocumentReader} from './LegalDocumentReader.js';
import {indexLegalDocuments,LEGAL_CHECKBOXES} from '../js/legalDocuments.js';
export const RegistrationLegalPanel={
 name:'RegistrationLegalPanel',components:{LegalDocumentReader},props:{controller:{type:Object,required:true},signedIn:Boolean,currentLang:{type:String,default:'en'}},emits:['accepted','cancel'],
 setup(props,{emit}){const terms=Vue.ref(false),privacy=Vue.ref(false),email=Vue.ref(''),code=Vue.ref('');
 const documentsReady=Vue.computed(()=>!!indexLegalDocuments(props.controller.legal.value));
 Vue.watch(()=>props.controller.legal.value,()=>{terms.value=false;privacy.value=false;},{flush:'sync'});
 async function accept(){if(props.controller.registrationAvailable===false||!terms.value||!privacy.value||!documentsReady.value||props.controller.busy.value)return;await props.controller.accept(true);if(props.controller.accepted.value)emit('accepted');}
 Vue.onMounted(()=>{if(props.controller.available&&!props.controller.legal.value&&!props.controller.accepted.value)void props.controller.load();});
 return {...props.controller,otpMaxLength:EMAIL_OTP_MAX_LENGTH,isEmailOtp,terms,privacy,email,code,accept,documentsReady,wording:LEGAL_CHECKBOXES};},
 template:`
 <section class="sdl-inset space-y-4 rounded-2xl border border-white/15 p-4 text-sm" aria-label="Registration legal acceptance">
  <h3 class="text-base font-bold text-white">Before you register</h3>
  <p v-if="!available" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs sm:text-sm text-amber-200">Registration is not available yet. Existing password sign-in is unchanged.</p>
  <template v-else>
   <legal-document-reader v-if="legal" :notice="legal" :current-lang="currentLang"></legal-document-reader>
   <p v-if="registrationAvailable===false" role="status" class="rounded-xl border border-amber-500/40 bg-amber-950/30 p-3 text-xs sm:text-sm text-amber-200">Staging document preview only. Registration acceptance and activation are held pending signed synthetic acceptance.</p>
   <template v-if="legal&&!accepted">
    <div class="space-y-2.5">
     <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-[#071624]/80 p-3"><input type="checkbox" v-model="terms" :disabled="busy||registrationAvailable===false||!documentsReady" class="mt-0.5 h-5 w-5 shrink-0 rounded"/><span class="min-w-0"><span class="block text-slate-100 leading-snug" lang="en">{{wording.terms.en}}</span><span class="mt-1 block text-xs sdl-muted leading-snug" lang="zh-Hant">{{wording.terms.zh}}</span></span></label>
     <label class="flex cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-[#071624]/80 p-3"><input type="checkbox" v-model="privacy" :disabled="busy||registrationAvailable===false||!documentsReady" class="mt-0.5 h-5 w-5 shrink-0 rounded"/><span class="min-w-0"><span class="block text-slate-100 leading-snug" lang="en">{{wording.privacy.en}}</span><span class="mt-1 block text-xs sdl-muted leading-snug" lang="zh-Hant">{{wording.privacy.zh}}</span></span></label>
    </div>
    <p class="text-xs sdl-muted leading-relaxed">Optional team video sharing is a separate choice after identity verification. / 私人球隊影片分享屬自選項目，將於身份核實後另行選擇。</p>
    <button type="button" @click="accept" :disabled="busy||registrationAvailable===false||!documentsReady||!terms||!privacy" class="sdl-primary w-full rounded-xl px-4 py-3 font-bold transition-colors disabled:opacity-50">Accept and continue</button>
   </template>
   <button v-if="!legal||!documentsReady" type="button" @click="load" :disabled="busy" class="sdl-secondary rounded-xl px-4 py-2.5 text-xs font-semibold">Load current legal documents</button>
   <template v-if="accepted&&documentsReady">
    <p role="status" class="rounded-xl border border-emerald-500/35 bg-emerald-950/30 p-3 text-xs sm:text-sm text-emerald-200">Legal acceptance recorded. Continue with your invited email.</p>
    <template v-if="!signedIn">
     <button type="button" @click="google" :disabled="busy||!googleAvailable" class="sdl-secondary w-full rounded-xl px-4 py-3 font-semibold transition-colors disabled:opacity-50">Register with Google {{googleAvailable?'':'· unavailable'}}</button>
     <label class="block text-xs font-bold uppercase tracking-[0.1em] text-slate-300">Invited email<input v-model="email" type="email" :disabled="busy||!emailAvailable" class="mt-1.5 block w-full rounded-xl border border-white/15 bg-[#071624] p-3 text-sm font-normal normal-case tracking-normal text-white"/></label>
     <button type="button" @click="emailCode(email)" :disabled="busy||!emailAvailable||!email" class="sdl-secondary w-full rounded-xl px-4 py-2.5 font-semibold transition-colors disabled:opacity-50">{{otpSent?'Resend email code':'Send email code'}}</button>
     <template v-if="otpSent">
      <label class="block text-xs font-bold uppercase tracking-[0.1em] text-slate-300">Verification code<input v-model="code" inputmode="numeric" autocomplete="one-time-code" :maxlength="otpMaxLength" class="mt-1.5 block w-full rounded-xl border border-white/15 bg-[#071624] p-3 text-sm font-normal normal-case tracking-normal text-white"/></label>
      <button type="button" @click="verifyCode(code)" :disabled="busy||!isEmailOtp(code)" class="sdl-primary w-full rounded-xl px-4 py-3 font-bold transition-colors disabled:opacity-50">Verify email</button>
     </template>
    </template>
    <button v-else type="button" @click="$emit('accepted')" class="sdl-primary w-full rounded-xl px-4 py-3 font-bold transition-colors">Continue to child confirmation</button>
   </template>
   <p v-if="busy" role="status" class="text-xs text-slate-300">Working securely…</p>
   <p v-if="error" role="alert" class="rounded-xl border border-amber-500/45 bg-amber-950/30 p-3 text-xs text-amber-200">{{error}}</p>
  </template>
  <button type="button" @click="$emit('cancel')" class="sdl-secondary rounded-xl px-4 py-2.5 text-xs font-semibold transition-colors">Cancel invitation</button>
 </section>`
};
