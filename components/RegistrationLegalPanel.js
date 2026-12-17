// No legal draft embedded; only current server-returned bundle rendered as text.
export const RegistrationLegalPanel={
 name:'RegistrationLegalPanel',props:{controller:{type:Object,required:true},signedIn:Boolean},emits:['accepted','cancel'],
 setup(props,{emit}){const terms=Vue.ref(false),privacy=Vue.ref(false),email=Vue.ref(''),code=Vue.ref('');
 Vue.watch(()=>props.controller.legal.value,()=>{terms.value=false;privacy.value=false;},{flush:'sync'});
 async function accept(){if(!terms.value||!privacy.value)return;await props.controller.accept(true);if(props.controller.accepted.value)emit('accepted');}
 Vue.onMounted(()=>{if(props.controller.available&&!props.controller.legal.value&&!props.controller.accepted.value)void props.controller.load();});
 return {...props.controller,terms,privacy,email,code,accept};},
 template:`
 <section class="sdl-inset space-y-3 rounded-xl border border-slate-600 p-3 text-sm" aria-label="Registration legal acceptance">
 <h3 class="font-bold">Before you register</h3>
 <p v-if="!available" role="status">Registration is not available yet. Existing password sign-in is unchanged.</p>
 <template v-else>
 <details v-if="legal" class="sdl-panel p-3"><summary class="cursor-pointer font-semibold">Terms, Privacy / PICS, guardian declaration and video sharing · {{legal.version}}</summary><div class="mt-3 whitespace-pre-wrap break-words max-h-80 overflow-y-auto">{{legal.text}}</div></details>
 <template v-if="legal&&!accepted"><label class="flex gap-2"><input type="checkbox" v-model="terms" :disabled="busy"/>I accept the Terms of Service.</label><label class="flex gap-2"><input type="checkbox" v-model="privacy" :disabled="busy"/>I accept the Privacy Policy / PICS.</label><button type="button" @click="accept" :disabled="busy||!terms||!privacy" class="sdl-primary w-full px-3 py-3">Accept and continue</button></template>
 <button v-if="!legal" type="button" @click="load" :disabled="busy" class="sdl-secondary px-3 py-2">Load current legal documents</button>
 <template v-if="accepted"><p role="status">Legal acceptance recorded. Continue with your invited email.</p><template v-if="!signedIn"><button type="button" @click="google" :disabled="busy||!googleAvailable" class="sdl-secondary w-full px-3 py-3">Register with Google {{googleAvailable?'':'· unavailable'}}</button><label class="block">Invited email<input v-model="email" type="email" :disabled="busy||!emailAvailable" class="mt-1 w-full rounded-lg bg-slate-800 p-3"/></label><button type="button" @click="emailCode(email)" :disabled="busy||!emailAvailable||!email" class="sdl-secondary w-full px-3 py-2">{{otpSent?'Resend email code':'Send email code'}}</button><template v-if="otpSent"><label class="block">Verification code<input v-model="code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" class="mt-1 w-full rounded-lg bg-slate-800 p-3"/></label><button type="button" @click="verifyCode(code)" :disabled="busy||code.length!==6" class="sdl-primary px-3 py-2">Verify email</button></template></template><button v-else type="button" @click="$emit('accepted')" class="sdl-primary px-3 py-2">Continue to child confirmation</button></template>
 <p v-if="busy" role="status">Working securely…</p><p v-if="error" role="alert" class="text-amber-300">{{error}}</p>
 </template><button type="button" @click="$emit('cancel')" class="sdl-secondary px-3 py-2">Cancel invitation</button>
 </section>`
};
