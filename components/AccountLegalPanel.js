// Existing-account legal receipt is non-blocking. No new authorization gate.
import {readNotice} from '../js/onboardingConsent02.js';
export const AccountLegalPanel={
 name:'AccountLegalPanel',props:{auth:{type:Object,required:true},service:{type:Object,required:true}},
 setup(props){
 const status=Vue.ref(null),legal=Vue.ref(null),busy=Vue.ref(false),error=Vue.ref(''),terms=Vue.ref(false),privacy=Vue.ref(false);let epoch=0,abort=null;
 function reset(){epoch++;abort?.abort();abort=null;status.value=null;legal.value=null;busy.value=false;error.value='';terms.value=false;privacy.value=false;}
 async function run(accept=false){
  if(busy.value||!props.auth.authReady.value||props.auth.authError.value)return;
  const identity=props.auth.captureInvitationSession();if(!props.auth.isCurrentInvitationSession(identity))return;
  const n=++epoch,c=new AbortController();abort=c;busy.value=true;error.value='';const timer=setTimeout(()=>c.abort(),15000);
  const current=()=>n===epoch&&!c.signal.aborted&&props.auth.isCurrentInvitationSession(identity);
  try{
   const doc=legal.value;if(accept&&(!doc||!terms.value||!privacy.value))return;
   const v=accept?await props.service.accountLegalAccept(doc,true,c.signal):await props.service.accountLegalStatus(c.signal);
   if(!current())return;if(v?.available!==true){status.value=null;legal.value=null;return;}
   if(typeof v.accepted!=='boolean')throw Error('Invalid status');
   status.value=v;terms.value=false;privacy.value=false;legal.value=null;
   if(!v.accepted){const d=readNotice(await props.service.legalNotice(c.signal));if(!current())return;if(!d||d.version!==v.version||d.digest!==v.digest)throw Error('Notice changed');legal.value=d;}
   else if(accept&&(v.version!==doc.version||v.digest!==doc.digest))throw Error('Notice changed');
  }catch{if(current()){status.value=null;legal.value=null;error.value='Legal status unavailable. Refresh to verify. Existing access is unchanged.';}}
  finally{clearTimeout(timer);if(n===epoch){busy.value=false;abort=null;}}
 }
 Vue.watch([()=>props.auth.authUser.value?.id,()=>props.auth.accountContext.value,()=>props.auth.authReady.value,()=>props.auth.authError.value],()=>{reset();const n=epoch;void Promise.resolve().then(()=>{if(n===epoch)void run();});},{immediate:true,flush:'sync'});Vue.onUnmounted(reset);
 return {status,legal,busy,error,terms,privacy,refresh:()=>run(),accept:()=>run(true)};
 },
 template:`<section v-if="status?.available||error" class="sdl-panel mb-4 space-y-3 p-4" aria-label="Account legal documents"><h2 class="font-bold">Terms and Privacy Policy</h2><p v-if="status?.accepted" class="text-sm">Current documents accepted · {{status.version}}</p><template v-else-if="legal"><details class="sdl-inset p-3"><summary class="cursor-pointer">Review current legal documents · {{legal.version}}</summary><p class="max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm">{{legal.text}}</p></details><label class="flex gap-2 text-sm"><input type="checkbox" v-model="terms"/>I accept the Terms of Service.</label><label class="flex gap-2 text-sm"><input type="checkbox" v-model="privacy"/>I accept the Privacy Policy / PICS.</label><button type="button" @click="accept" :disabled="busy||!terms||!privacy" class="sdl-primary px-3 py-2">Record acceptance</button></template><p v-if="error" role="alert" class="text-sm">{{error}}</p><button v-if="error" type="button" @click="refresh" :disabled="busy" class="sdl-secondary px-3 py-2">Refresh</button></section>`
};