import {CLUBHOUSE_VIEW_BACKEND_ACCEPTED} from '../js/clubhouseMvpPolicy.js';
import {CONSENT02_RELEASE_ACCEPTED,readNotice,readVideoResults} from '../js/onboardingConsent02.js';
// AUTH-01 recipient controller. Raw token lives in closure only. No local/session storage.
const tokenPattern=/^[a-f0-9]{64}$/;
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export function normalizeInvitationPreview(data,email){
 if(!data||!uuid.test(data.id??'')||!uuid.test(data.preview_id??'')||typeof data.email!=='string'||data.email.toLowerCase()!==String(email||'').toLowerCase()||
  !Array.isArray(data.players)||data.players.length<1||data.players.length>10||new Set(data.players.map(p=>p.id)).size!==data.players.length||
  data.players.some(p=>!uuid.test(p.id??'')||typeof p.name!=='string'||!['parent','guardian'].includes(p.relationship))||
  typeof data.notice?.version!=='string'||!data.notice.version||!tokenPattern.test(data.notice.digest??'')||typeof data.notice.text!=='string'||!data.notice.text.trim())throw new Error('Invalid invitation response. Request a fresh preview.');
 return {status:'verified',proposalId:data.id,recipientEmail:data.email,children:data.players.map(p=>({id:p.id,name:p.name,team:p.team,jersey:p.jersey,relationship:p.relationship})),club:data.club&&uuid.test(data.club.id??'')&&typeof data.club.name==='string'&&data.club.name.trim()?{id:data.club.id,name:data.club.name}:null,suggestedName:typeof data.suggested_name==='string'?data.suggested_name:'',suggestedMobile:typeof data.suggested_mobile==='string'?data.suggested_mobile:''};
}
export function useGuardianInvitation({auth,service,registration,onLinked=async()=>{},releaseAccepted=CONSENT02_RELEASE_ACCEPTED}){
 const proposal=Vue.ref(null),privacyNotice=Vue.ref(null),activationAvailable=Vue.computed(()=>releaseAccepted&&registration.accepted.value&&proposal.value?.status==='verified'),busy=Vue.ref(false),error=Vue.ref(''),notice=Vue.ref(''),finished=Vue.ref(false);
 let token='',preview=null,epoch=0,abort=null,identity=null;
 const clearPreview=()=>{preview=null;proposal.value=null;privacyNotice.value=null;};
 function reset(){epoch++;abort?.abort();abort=null;token='';identity=null;clearPreview();busy.value=false;error.value='';notice.value='';finished.value=false;}
 function begin(value){reset();if(tokenPattern.test(value)){token=value;identity=auth.captureInvitationSession();}}
 const valid=()=>!!token&&auth.isCurrentInvitationSession(identity);
 async function run(work,apply){
  if(busy.value||!valid()||finished.value)return false;
  const n=++epoch,c=new AbortController();abort=c;busy.value=true;error.value='';notice.value='';
  const current=()=>n===epoch&&valid()&&!c.signal.aborted;
  const timer=setTimeout(()=>c.abort(),15000);
  try{const result=await work(c.signal);if(!current()){if(n===epoch&&valid()&&c.signal.aborted){clearPreview();error.value='Request timed out. Refresh the invitation before retrying.';}return false;}await apply(result,current);return true;}
  catch(e){if(n===epoch&&valid()){clearPreview();const status=e.status;if(status===409||status===403)registration.renew();proposal.value={status:status===410?'expired':status===409?'changed':status===403?'invalid':status===503?'notice_unavailable':'pending'};error.value=status===503?'The approved privacy notice or onboarding service is not available. No association was activated.':status===409?'Invitation changed or was already used. Refresh the invitation before continuing.':status===403?'Invitation unavailable for this account. Verify the invited email.':status===410?'Invitation expired, revoked or requires reissue. Contact your Team Manager.':status===429?'Too many requests. Try again later.':'The request could not be confirmed. Refresh the invitation before retrying.';}return false;}
  finally{clearTimeout(timer);if(n===epoch){busy.value=false;abort=null;}}
 }
 async function load(){if(busy.value||!valid()||finished.value)return;clearPreview();const ctx=registration.context();if(!releaseAccepted||ctx?.token!==token||!ctx.receipt){proposal.value={status:'notice_unavailable'};return;}await run(s=>service.preview(token,ctx.receipt.acceptance_token,s),data=>{const p=normalizeInvitationPreview(data,auth.authUser.value?.email),n=readNotice(data.notice);if(!n||n.version!==ctx.notice?.version||n.digest!==ctx.notice?.digest)throw Object.assign(Error('Notice changed'),{status:409});preview=data;proposal.value={...p,existingAccount:false,existingProfile:!!auth.accountContext.value};privacyNotice.value=n;});}
 async function complete(payload){
  const ctx=registration.context();if(!activationAvailable.value||!preview||proposal.value?.status!=='verified'||ctx?.token!==token||!ctx.receipt||payload?.proposalId!==preview.id||payload.guardianConfirmed!==true||typeof payload.video!== 'boolean'||(payload.video&&(!proposal.value.club||!CLUBHOUSE_VIEW_BACKEND_ACCEPTED)))return;
  const ids=payload.confirmedPlayerIds;if(!Array.isArray(ids)||ids.length!==preview.players.length||new Set(ids).size!==ids.length||!preview.players.every(p=>ids.includes(p.id)))return;
  const f=payload.profile;if(!f?.fullName||!['en','zh','ja'].includes(f.preferredLanguage))return;
  // Existing account details are explicitly reviewed, never silently filled from user metadata.
  // For existing profiles no mobile update is submitted. Server preserves profiles and relationships.
  await run(s=>service.confirm(token,ctx.receipt.acceptance_token,preview,ids,{name:f.fullName,language:f.preferredLanguage==='zh'?'zh-Hant':f.preferredLanguage,mobile:proposal.value.existingProfile?null:f.mobile,guardian:true,video:payload.video},s),async(result,current)=>{
   if(result?.id!==preview.id)throw Error('Unexpected confirmation receipt');const video=readVideoResults(result,ids,payload.video);
   if(!current())return;finished.value=true;clearPreview();token='';notice.value='Invitation confirmed. Refreshing authorized access…';registration.reset();await onLinked({receipt:result,video});
  });
 }
 async function report(reason){if(!preview||proposal.value?.status!=='verified'||typeof reason!=='string'||!reason.trim()||reason.length>500)return;await run(s=>service.report(token,preview,reason,s),()=>{finished.value=true;clearPreview();token='';registration.reset();notice.value='Correction request recorded. Contact your Team Manager for a replacement invitation.';});}
 return {proposal,privacyNotice,activationAvailable,busy,error,notice,finished,begin,reset,load,complete,report};
}
