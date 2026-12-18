import {RegistrationLegalPanel} from './RegistrationLegalPanel.js';
import {ParentOnboardingWizard} from './ParentOnboardingWizard.js';
export const InviteOnboarding={
 name:'InviteOnboarding',components:{ParentOnboardingWizard,RegistrationLegalPanel},props:{controller:{type:Object,required:true},registration:{type:Object,required:true},accountEmail:{type:String,required:true},currentLang:{type:String,default:'en'}},emits:['dismiss','sign-out'],
 setup(props){const reason=Vue.ref(''),reporting=Vue.ref(false);Vue.watch(()=>props.registration.accepted.value,ok=>{if(ok&&!props.controller.finished.value)void props.controller.load();else reporting.value=false;},{immediate:true});Vue.onUnmounted(()=>{reason.value='';reporting.value=false;});return {...props.controller,reason,reporting};},
 template:`
 <section class="sd-onboarding-stage sd-onboarding-modern sd-dark-region relative min-h-screen w-full overflow-x-hidden px-4 py-6 sm:px-6 sm:py-10 flex flex-col justify-center" aria-label="Private club invitation">
  <div class="sd-ambient-layer" aria-hidden="true">
   <div class="sd-ambient-glow-1"></div>
   <div class="sd-ambient-glow-2"></div>
   <div class="sd-ambient-glow-3"></div>
  </div>
  <div class="relative z-10 mx-auto w-full max-w-5xl space-y-5">
   <header class="flex items-center justify-between gap-3">
    <img class="sd-wordmark w-[156px] sm:w-[178px] max-w-full" src="./assets/brand/horizontal-dark.svg" alt="Sideline Diary">
    <div class="flex items-center gap-2 shrink-0">
     <button type="button" @click="$emit('dismiss')" :disabled="busy" class="sd-top-pill rounded-full px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50">Not now</button>
     <button type="button" @click="$emit('sign-out')" :disabled="busy" class="sd-top-pill hidden lg:inline-flex items-center rounded-full px-4 py-1.5 text-xs font-semibold transition-colors disabled:opacity-50">Sign out</button>
    </div>
   </header>

   <div v-if="!finished&&!registration.accepted.value" class="sd-onboarding-card rounded-2xl lg:rounded-3xl overflow-hidden lg:grid lg:grid-cols-12">
    <aside class="hidden lg:flex lg:col-span-4 sd-onboarding-rail flex-col justify-between border-r p-8">
     <div>
      <p class="text-[11px] font-bold uppercase tracking-[0.16em] text-[#8ad66b]">FAMILY ONBOARDING</p>
      <h2 class="mt-2 text-2xl font-extrabold tracking-tight text-white leading-snug">Welcome to Sideline Diary</h2>
      <p class="mt-2 text-sm leading-relaxed text-slate-400">Follow your child's sporting journey and stay connected with their team.</p>
     </div>
     <p class="text-xs leading-relaxed text-slate-400">Private club invitation. Review and accept the legal terms before confirming your children.</p>
    </aside>
    <div class="lg:col-span-8 p-5 sm:p-7 lg:p-9 space-y-4">
     <div class="lg:hidden">
      <p class="text-[11px] font-bold uppercase tracking-[0.14em] text-[#8ad66b]">FAMILY ONBOARDING</p>
      <h2 class="mt-1.5 text-xl font-extrabold tracking-tight text-white">Welcome to Sideline Diary</h2>
      <p class="mt-1 text-xs text-slate-300/90">Follow your child's sporting journey and stay connected with their team.</p>
     </div>
     <registration-legal-panel :controller="registration" :current-lang="currentLang" signed-in @cancel="$emit('dismiss')"></registration-legal-panel>
    </div>
   </div>

   <parent-onboarding-wizard v-if="!finished&&registration.accepted.value" :account-email="accountEmail" :proposal="proposal" :privacy-notice="privacyNotice" :current-lang="currentLang" :activation-available="activationAvailable" :busy="busy" :error="error" @complete="complete" @incorrect="reporting=true"></parent-onboarding-wizard>

   <form v-if="reporting&&proposal?.status==='verified'&&!finished" @submit.prevent="report(reason)" class="sd-onboarding-card rounded-2xl p-5 sm:p-6 space-y-4">
    <label class="block text-sm font-bold text-white">What needs correction?<textarea v-model="reason" maxlength="500" required rows="3" placeholder="Tell your Team Manager which player or detail needs updating..." class="mt-2 block w-full p-3 text-sm font-normal"></textarea></label>
    <div class="flex flex-wrap items-center gap-2.5">
     <button type="submit" :disabled="busy||!reason.trim()" class="sd-onboard-primary px-5 py-3 text-sm transition-colors disabled:opacity-50">Submit correction request</button>
     <button type="button" @click="reporting=false;reason=''" class="sd-onboard-secondary px-4 py-3 text-sm transition-colors">Cancel</button>
    </div>
   </form>

   <p v-if="notice" role="status" class="rounded-xl border border-emerald-500/35 bg-emerald-950/35 px-4 py-3 text-sm text-emerald-200">{{notice}}</p>

   <div v-if="!finished&&registration.accepted.value&&proposal?.status!=='verified'" class="flex justify-center">
    <button type="button" @click="load" :disabled="busy" class="sd-onboard-secondary px-5 py-2.5 text-sm transition-colors disabled:opacity-50">{{busy?'Checking invitation…':'Refresh invitation'}}</button>
   </div>

   <div class="lg:hidden pt-1 text-center">
    <button type="button" @click="$emit('sign-out')" :disabled="busy" class="px-4 py-2 text-xs font-semibold text-slate-300 hover:text-white transition-colors disabled:opacity-50">Sign out</button>
   </div>
  </div>
 </section>`
};