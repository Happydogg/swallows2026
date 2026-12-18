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
 <section class="sdl-inset space-y-3 rounded-xl border border-slate-600 p-3 text-sm" aria-label="Registration legal acceptance">
 <h3 class="font-bold">Before you register</h3>
 <p v-if="!available" role="status">Registration is not available yet. Existing password sign-in is unchanged.</p>
 <template v-else>
 <legal-document-reader v-if="legal" :notice="legal" :current-lang="currentLang"></legal-document-reader>
 <p v-if="registrationAvailable===false" role="status" class="text-sm text-amber-300">Staging document preview only. Registration acceptance and activation are held pending signed synthetic acceptance.</p><template v-if="legal&&!accepted"><label class="flex gap-3 py-2"><input type="checkbox" v-model="terms" :disabled="busy||registrationAvailable===false||!documentsReady" class="mt-1 h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.terms.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.terms.zh}}</span></span></label><label class="flex gap-3 py-2"><input type="checkbox" v-model="privacy" :disabled="busy||registrationAvailable===false||!documentsReady" class="mt-1 h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.privacy.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.privacy.zh}}</span></span></label><p class="text-xs sdl-muted">Optional team video sharing is a separate choice after identity verification. / 私人球隊影片分享屬自選項目，將於身份核實後另行選擇。</p><button type="button" @click="accept" :disabled="busy||registrationAvailable===false||!documentsReady||!terms||!privacy" class="sdl-primary w-full px-3 py-3">Accept and continue</button></template>
 <button v-if="!legal||!documentsReady" type="button" @click="load" :disabled="busy" class="sdl-secondary px-3 py-2">Load current legal documents</button>
 <template v-if="accepted&&documentsReady"><p role="status">Legal acceptance recorded. Continue with your invited email.</p><template v-if="!signedIn"><button type="button" @click="google" :disabled="busy||!googleAvailable" class="sdl-secondary w-full px-3 py-3">Register with Google {{googleAvailable?'':'· unavailable'}}</button><label class="block">Invited email<input v-model="email" type="email" :disabled="busy||!emailAvailable" class="mt-1 w-full rounded-lg bg-slate-800 p-3"/></label><button type="button" @click="emailCode(email)" :disabled="busy||!emailAvailable||!email" class="sdl-secondary w-full px-3 py-2">{{otpSent?'Resend email code':'Send email code'}}</button><template v-if="otpSent"><label class="block">Verification code<input v-model="code" inputmode="numeric" autocomplete="one-time-code" :maxlength="otpMaxLength" class="mt-1 w-full rounded-lg bg-slate-800 p-3"/></label><button type="button" @click="verifyCode(code)" :disabled="busy||!isEmailOtp(code)" class="sdl-primary px-3 py-2">Verify email</button></template></template><button v-else type="button" @click="$emit('accepted')" class="sdl-primary px-3 py-2">Continue to child confirmation</button></template>
 <p v-if="busy" role="status">Working securely…</p><p v-if="error" role="alert" class="text-amber-300">{{error}}</p>
 </template><button type="button" @click="$emit('cancel')" class="sdl-secondary px-3 py-2">Cancel invitation</button>
 </section>`
};
