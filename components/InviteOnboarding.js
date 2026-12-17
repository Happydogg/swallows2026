// AUTH-01: keep the verified server-owned legacy controller and its gate.
// New multi-step activation is not wired to a live backend until SDL-004 supplies
// recipient verification, proposal, account and consent contracts.
export const InviteOnboarding={
 name:'InviteOnboarding',
 props:{controller:{type:Object,required:true},accountEmail:{type:String,required:true}},
 emits:['dismiss'],
 setup(props){const reveal=Vue.ref(false);return {...props.controller,reveal};},
 template:`
 <section class="sdl-panel mb-5 space-y-4 p-4 sm:p-6" aria-label="Private club invitation">
  <div class="flex items-start justify-between gap-2"><div><p class="text-xs font-bold text-emerald-300">SIDELINE DIARY · FAMILY ONBOARDING</p><h2 class="mt-2 text-2xl font-black">Welcome to Sideline Diary</h2><p class="mt-2 text-sm sdl-muted">Follow your child's sporting journey and stay connected with their team.</p></div><button type="button" @click="$emit('dismiss')" class="sdl-secondary px-3 py-2 text-sm">Not now</button></div>
  <ol class="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Parent onboarding progress">
   <li v-for="(title,i) in ['Verify your account','Confirm your children','Complete your account','Privacy and confirmation']" :key="title" class="sdl-inset p-3 text-xs font-semibold" :aria-current="i===0?'step':undefined"><span class="mb-1 block text-emerald-300">Step {{i+1}}</span>{{title}}</li>
  </ol>
  <div class="sdl-inset space-y-2 p-4"><h3 class="font-bold">1. Verify your account</h3><p class="text-sm">Signed in as <strong class="break-all">{{accountEmail}}</strong>.</p><p class="text-sm sdl-muted">Your invitation recipient and link still require server verification. No player information is displayed until that check succeeds.</p></div>
  <div role="status" class="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-sm text-amber-300">The new invitation verification and onboarding service is not available yet. No child has been linked by this screen. If your link is expired, revoked or incorrect, contact your Team Manager.</div>
  <details class="sdl-inset p-3"><summary class="cursor-pointer py-2 font-semibold">What happens next?</summary><div class="space-y-3 pt-2 text-sm"><p><strong>2. Confirm your children</strong><br/>Review only the children listed by the verified invitation, or report an incorrect or missing child.</p><p><strong>3. Complete your account</strong><br/>Full name, verified email, optional mobile and language. Password is optional with passwordless sign-in. Existing accounts skip registration.</p><p><strong>4. Privacy and confirmation</strong><br/>Review the approved privacy notice and guardian confirmation. Optional media sharing is separate and never preselected.</p></div></details>
  <details v-if="enabled" class="sdl-inset p-3"><summary class="cursor-pointer py-2 text-sm font-semibold">Existing verified invitation service</summary><form @submit.prevent="redeem" class="mt-3 space-y-3"><label for="sdl-guardian-invite" class="block text-sm">Private invitation token</label><input id="sdl-guardian-invite" v-model="redemptionToken" :type="reveal?'text':'password'" autocomplete="off" minlength="64" maxlength="64" required :disabled="busy" class="w-full rounded-xl border border-slate-600 bg-slate-950 p-3"/><button type="button" @click="reveal=!reveal" class="sdl-secondary px-3 py-2">{{reveal?'Hide token':'Show token'}}</button><button type="submit" :disabled="busy||!redemptionToken||redemptionToken.length!==64" class="sdl-primary w-full px-3 py-2">Verify and connect my child</button></form></details>
  <p v-if="error" role="alert" class="text-sm text-rose-200">{{error}}</p><p v-if="notice" role="status" class="text-sm text-emerald-300">{{notice}}</p>
 </section>`
};
