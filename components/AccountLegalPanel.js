// Nonblocking existing-account legal receipt; server status remains authoritative.
import {readNotice,CONSENT02_RELEASE_ACCEPTED} from '../js/onboardingConsent02.js';
import {indexLegalDocuments,LEGAL_CHECKBOXES} from '../js/legalDocuments.js';
import {LegalDocumentReader} from './LegalDocumentReader.js';
export const AccountLegalPanel={
 name:'AccountLegalPanel',components:{LegalDocumentReader},props:{auth:{type:Object,required:true},service:{type:Object,required:true},currentLang:{type:String,default:'en'},location:{type:String,default:'me'},acceptanceAvailable:{type:Boolean,default:CONSENT02_RELEASE_ACCEPTED}},
 setup(props){
 const status=Vue.ref(null),legal=Vue.ref(null),busy=Vue.ref(false),error=Vue.ref(''),terms=Vue.ref(false),privacy=Vue.ref(false),dismissed=Vue.ref(false),reviewOpen=Vue.ref(false);
 const ready=Vue.computed(()=>!!indexLegalDocuments(legal.value)&&legal.value.version===status.value?.version&&legal.value.digest===status.value?.digest);
 let epoch=0,abort=null;
 function reset(){epoch++;abort?.abort();abort=null;status.value=null;legal.value=null;busy.value=false;error.value='';terms.value=false;privacy.value=false;dismissed.value=false;reviewOpen.value=false;}
 async function run(accept=false){
  if(busy.value||!props.auth.authReady.value||props.auth.authError.value)return;
  if(accept&&(!props.acceptanceAvailable||!ready.value||!terms.value||!privacy.value||status.value?.accepted!==false))return;
  const identity=props.auth.captureInvitationSession();if(!props.auth.isCurrentInvitationSession(identity))return;
  const n=++epoch,c=new AbortController();abort=c;busy.value=true;error.value='';const timer=setTimeout(()=>c.abort(),15000);
  const current=()=>n===epoch&&!c.signal.aborted&&props.auth.isCurrentInvitationSession(identity);
  try{
   const doc=legal.value;const v=accept?await props.service.accountLegalAccept(doc,true,c.signal):await props.service.accountLegalStatus(c.signal);
   if(!current())return;
   if(v?.available===false){if(accept)throw Error('Acceptance not confirmed');status.value={available:false};legal.value=null;return;}
   if(v?.available!==true||typeof v.accepted!=='boolean'||typeof v.version!=='string'||!v.version||!/^[a-f0-9]{64}$/.test(v.digest??''))throw Error('Invalid status');
   if(accept&&(!v.accepted||v.version!==doc.version||v.digest!==doc.digest))throw Error('Acceptance not confirmed');
   const changed=v.version!==status.value?.version||v.digest!==status.value?.digest;
   if(changed){dismissed.value=false;reviewOpen.value=false;}
   status.value=v;terms.value=false;privacy.value=false;legal.value=null;
   const d=readNotice(await props.service.legalNotice(c.signal));if(!current())return;
   if(!d||d.version!==v.version||d.digest!==v.digest||!indexLegalDocuments(d))throw Error('Notice unavailable or changed');
   legal.value=d;if(accept)reviewOpen.value=false;
  }catch{if(current()){status.value=null;legal.value=null;terms.value=false;privacy.value=false;error.value='Legal status unavailable. Refresh to verify. Existing access is unchanged.';}}
  finally{clearTimeout(timer);if(n===epoch){if(c.signal.aborted&&props.auth.isCurrentInvitationSession(identity)){status.value=null;legal.value=null;terms.value=false;privacy.value=false;error.value='Request timed out. Refresh to verify. Existing access is unchanged.';}busy.value=false;abort=null;}}
 }
 Vue.watch([()=>props.auth.authUser.value?.id,()=>props.auth.accountContext.value,()=>props.auth.authReady.value,()=>props.auth.authError.value],()=>{reset();const n=epoch;void Promise.resolve().then(()=>{if(n===epoch)void run();});},{immediate:true,flush:'sync'});Vue.onUnmounted(reset);
 Vue.watch(()=>props.location,()=>{reviewOpen.value=false;terms.value=false;privacy.value=false;});
 const show=Vue.computed(()=>props.location==='me'||(!dismissed.value&&status.value?.available===true&&status.value?.accepted===false));
 function defer(){dismissed.value=true;reviewOpen.value=false;terms.value=false;privacy.value=false;}
 const copy={
  en:{title:'Terms & Privacy Policy',checking:'Checking legal status…',accepted:'Current documents accepted',pending:'Please review and accept the updated legal documents. Your existing account access is unchanged.',unavailable:'Current legal documents are not available.',review:'Review documents',close:'Close review',notNow:'Not now',accept:'Record acceptance',refresh:'Refresh',note:'Legal acceptance does not grant optional video sharing.'},
  zh:{title:'使用條款及私隱政策',checking:'正在查核法律文件狀態…',accepted:'已接受現行文件',pending:'請閱覽並接受現行法律文件；現有帳戶的存取權限不變。',unavailable:'現行法律文件暫未提供。',review:'閱覽文件',close:'關閉',notNow:'稍後',accept:'確認接受',refresh:'重新整理',note:'接受法律文件並不授予自選影片分享權限。'},
  ja:{title:'利用規約・プライバシーポリシー',checking:'規約の確認中…',accepted:'最新の規約に同意済み',pending:'最新の規約をご確認ください。現在のアクセス権限は変わりません。',unavailable:'現在の規約は利用できません。',review:'規約を確認',close:'閉じる',notNow:'後で',accept:'同意を記録',refresh:'更新',note:'規約への同意は任意の動画共有を許可するものではありません。'}
 };
 const text=key=>(copy[props.currentLang]||copy.en)[key]||copy.en[key];
 return {status,legal,busy,error,terms,privacy,ready,show,reviewOpen,defer,text,wording:LEGAL_CHECKBOXES,refresh:()=>run(),accept:()=>run(true)};
 },
 template:`
 <section v-if="show" class="sdl-panel space-y-3 p-4 sm:p-5" :class="location==='home' ? 'mb-4' : ''" aria-label="Account legal documents">
 <div class="flex flex-wrap items-center justify-between gap-2">
  <h2 class="sdl-section-title">{{text('title')}}</h2>
  <span v-if="status?.accepted&&ready" role="status" class="rounded-full border border-emerald-500/40 bg-emerald-950/30 px-2.5 py-0.5 text-xs font-semibold text-emerald-200">{{text('accepted')}}</span>
 </div>
 <p v-if="busy" role="status" class="text-sm sdl-muted">{{text('checking')}}</p>
 <p v-else-if="status?.accepted&&ready" class="text-xs sdl-muted">{{status.version}}</p>
 <p v-else-if="status?.available&&!status.accepted" class="text-sm">{{text('pending')}}</p>
 <p v-else-if="status?.available===false" class="text-sm sdl-muted">{{text('unavailable')}}</p>
 <div class="flex flex-wrap items-center gap-2">
  <button v-if="ready" type="button" @click="reviewOpen=!reviewOpen" :aria-expanded="reviewOpen" :disabled="busy" class="sdl-secondary px-3 py-2 text-sm font-semibold">{{reviewOpen?text('close'):text('review')}}</button>
  <button v-if="location==='home'&&!status?.accepted" type="button" @click="defer" :disabled="busy" class="sdl-secondary px-3 py-2 text-sm">{{text('notNow')}}</button>
  <button v-if="error||(location==='me'&&!ready)" type="button" @click="refresh" :disabled="busy" class="sdl-secondary px-3 py-2 text-sm">{{text('refresh')}}</button>
 </div>
 <template v-if="reviewOpen&&ready"><legal-document-reader :notice="legal" :current-lang="currentLang"></legal-document-reader><template v-if="!status.accepted"><p v-if="!acceptanceAvailable" class="text-sm text-amber-300">Staging document review only. Acceptance is held pending functional verification.</p><label class="flex gap-3 py-2 text-sm"><input type="checkbox" v-model="terms" :disabled="busy||!acceptanceAvailable" class="mt-1 h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.terms.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.terms.zh}}</span></span></label><label class="flex gap-3 py-2 text-sm"><input type="checkbox" v-model="privacy" :disabled="busy||!acceptanceAvailable" class="mt-1 h-5 w-5 shrink-0"/><span><span class="block" lang="en">{{wording.privacy.en}}</span><span class="block text-xs sdl-muted" lang="zh-Hant">{{wording.privacy.zh}}</span></span></label><p class="text-xs sdl-muted">{{text('note')}}</p><button type="button" @click="accept" :disabled="busy||!acceptanceAvailable||!ready||!terms||!privacy" class="sdl-primary w-full px-3 py-2 font-semibold">{{text('accept')}}</button></template></template>
 <p v-if="error" role="alert" class="text-sm text-amber-300">{{error}}</p>
 </section>`
};