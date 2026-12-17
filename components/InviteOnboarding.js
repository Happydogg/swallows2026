import {RegistrationLegalPanel} from './RegistrationLegalPanel.js';
import {ParentOnboardingWizard} from './ParentOnboardingWizard.js';
export const InviteOnboarding={
 name:'InviteOnboarding',components:{ParentOnboardingWizard,RegistrationLegalPanel},props:{controller:{type:Object,required:true},registration:{type:Object,required:true},accountEmail:{type:String,required:true},currentLang:{type:String,default:'en'}},emits:['dismiss','sign-out'],
 setup(props){const reason=Vue.ref(''),reporting=Vue.ref(false);Vue.watch(()=>props.registration.accepted.value,ok=>{if(ok&&!props.controller.finished.value)void props.controller.load();else reporting.value=false;},{immediate:true});Vue.onUnmounted(()=>{reason.value='';reporting.value=false;});return {...props.controller,reason,reporting};},
 template:`
 <section class="sdl-panel mb-5 space-y-4 p-4 sm:p-6" aria-label="Private club invitation">
 <header class="flex items-start justify-between gap-2"><div><p class="text-xs font-bold text-emerald-300">SIDELINE DIARY · FAMILY ONBOARDING</p><h2 class="mt-2 text-2xl font-black">Welcome to Sideline Diary</h2><p class="mt-2 text-sm sdl-muted">Follow your child's sporting journey and stay connected with their team.</p></div><button type="button" @click="$emit('dismiss')" :disabled="busy" class="sdl-secondary px-3 py-2 text-sm">Not now</button></header>
 <registration-legal-panel v-if="!finished&&!registration.accepted.value" :controller="registration" :current-lang="currentLang" signed-in @cancel="$emit('dismiss')"></registration-legal-panel>
 <parent-onboarding-wizard v-if="!finished&&registration.accepted.value" :account-email="accountEmail" :proposal="proposal" :privacy-notice="privacyNotice" :current-lang="currentLang" :activation-available="activationAvailable" :busy="busy" :error="error" @complete="complete" @incorrect="reporting=true"></parent-onboarding-wizard>
 <form v-if="reporting&&proposal?.status==='verified'&&!finished" @submit.prevent="report(reason)" class="sdl-inset space-y-3 p-4"><label class="block text-sm font-bold">What needs correction?<textarea v-model="reason" maxlength="500" required class="mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3"></textarea></label><button type="submit" :disabled="busy||!reason.trim()" class="sdl-primary px-4 py-3">Submit correction request</button><button type="button" @click="reporting=false;reason=''" class="sdl-secondary ml-2 px-3 py-3">Cancel</button></form>
 <p v-if="notice" role="status" class="text-sm text-emerald-300">{{notice}}</p>
 <button v-if="!finished&&registration.accepted.value&&proposal?.status!=='verified'" type="button" @click="load" :disabled="busy" class="sdl-secondary px-4 py-3 text-sm">{{busy?'Checking invitation…':'Refresh invitation'}}</button>
 <button type="button" @click="$emit('sign-out')" :disabled="busy" class="sdl-secondary px-4 py-3 text-sm">Sign out</button>
 </section>`
};