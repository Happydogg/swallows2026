// AUTH-01: keep the verified server-owned legacy controller and its gate.
// New multi-step activation is not wired to a live backend until SDL-004 supplies
// recipient verification, proposal, account and consent contracts.
import { ParentOnboardingWizard } from './ParentOnboardingWizard.js';
export const InviteOnboarding={
 components:{ParentOnboardingWizard},
 name:'InviteOnboarding',
 props:{controller:{type:Object,required:true},accountEmail:{type:String,required:true}},
 emits:['dismiss'],
 setup(props){const reveal=Vue.ref(false);return {...props.controller,reveal};},
 template:`
 <section class="sdl-panel mb-5 space-y-4 p-4 sm:p-6" aria-label="Private club invitation">
  <div class="flex items-start justify-between gap-2"><div><p class="text-xs font-bold text-emerald-300">SIDELINE DIARY · FAMILY ONBOARDING</p><h2 class="mt-2 text-2xl font-black">Welcome to Sideline Diary</h2><p class="mt-2 text-sm sdl-muted">Follow your child's sporting journey and stay connected with their team.</p></div><button type="button" @click="$emit('dismiss')" class="sdl-secondary px-3 py-2 text-sm">Not now</button></div>
  <parent-onboarding-wizard :account-email="accountEmail"></parent-onboarding-wizard>
  <details v-if="enabled" class="sdl-inset p-3"><summary class="cursor-pointer py-2 text-sm font-semibold">Existing verified invitation service</summary><form @submit.prevent="redeem" class="mt-3 space-y-3"><label for="sdl-guardian-invite" class="block text-sm">Private invitation token</label><input id="sdl-guardian-invite" v-model="redemptionToken" :type="reveal?'text':'password'" autocomplete="off" minlength="64" maxlength="64" required :disabled="busy" class="w-full rounded-xl border border-slate-600 bg-slate-950 p-3"/><button type="button" @click="reveal=!reveal" class="sdl-secondary px-3 py-2">{{reveal?'Hide token':'Show token'}}</button><button type="submit" :disabled="busy||!redemptionToken||redemptionToken.length!==64" class="sdl-primary w-full px-3 py-2">Verify and connect my child</button></form></details>
  <p v-if="error" role="alert" class="text-sm text-rose-200">{{error}}</p><p v-if="notice" role="status" class="text-sm text-emerald-300">{{notice}}</p>
 </section>`
};
