import {CONSENT02_RELEASE_ACCEPTED,AUTH02_LEGAL_READ_ACCEPTED,AUTH02_GOOGLE_ACCEPTED,AUTH02_EMAIL_ACCEPTED,resolveAuthRedirect,isSecret,readReceipt,readNotice,isEmailOtp} from '../js/onboardingConsent02.js';
// One per-tab receipt, never a URL parameter. No persistent storage outside the
// OAuth redirect handoff. Caller clears on signout, cancellation or account switch.
export function useRegistrationAcceptance({service,client,storage,origin,releaseAccepted=CONSENT02_RELEASE_ACCEPTED,legalReadAccepted=AUTH02_LEGAL_READ_ACCEPTED,googleAccepted=AUTH02_GOOGLE_ACCEPTED,emailAccepted=AUTH02_EMAIL_ACCEPTED,now=()=>Date.now()}){
 const legal=Vue.ref(null),busy=Vue.ref(false),error=Vue.ref(''),accepted=Vue.ref(false),hasInvite=Vue.ref(false),otpSent=Vue.ref(false);
 const redirectTo=resolveAuthRedirect(origin);
 let token='',receipt=null,revision=0,abort=null,timer=null,otpEmail='';
 const key='sdl.auth02.redirect';const drop=()=>{try{storage?.removeItem(key)}catch{}};
 const clearReceipt=()=>{clearTimeout(timer);timer=null;receipt=null;accepted.value=false;otpSent.value=false;otpEmail='';drop();};
 function reset(){revision++;abort?.abort();abort=null;clearReceipt();token='';hasInvite.value=false;legal.value=null;busy.value=false;error.value='';}
 function begin(value){reset();if(isSecret(value)){token=value;hasInvite.value=true;}}
 function expire(){revision++;abort?.abort();abort=null;busy.value=false;clearReceipt();legal.value=null;error.value='Registration acceptance expired. Review the current documents again.';}
 function keep(r){receipt=r;accepted.value=true;clearTimeout(timer);timer=setTimeout(expire,Math.max(0,Date.parse(r.expires_at)-now()));}
 function currentReceipt(){return receipt&&Date.parse(receipt.expires_at)>now()?receipt:null;}
 function context(){return token?{token,receipt:currentReceipt(),notice:legal.value}:null;}
 function restore(){
  if(!releaseAccepted){drop();return false;}let raw;try{raw=storage?.getItem(key)}catch{}drop();
  if(!raw)return false;try{const v=JSON.parse(raw),r=readReceipt(v.receipt,now()),n=readNotice(v.notice);if(!isSecret(v.token)||!r||!n||!redirectTo)return false;begin(v.token);legal.value=n;keep(r);return true;}catch{return false;}
 }
 async function run(work,apply,readOnly=false){if(!(releaseAccepted||(readOnly&&legalReadAccepted))||!hasInvite.value||busy.value)return false;const e=++revision,c=new AbortController();abort=c;busy.value=true;error.value='';const timeout=setTimeout(()=>c.abort(),15000);
  try{const v=await work(c.signal);if(e!==revision||c.signal.aborted){if(e===revision)error.value='Request timed out. Verify status before retrying.';return false;}apply(v);return true;}catch(err){if(e===revision){if(err.status===409){clearReceipt();legal.value=null;}error.value=err.status===429?'Too many requests. Try again later.':err.status===403?'Invitation unavailable. Contact your Team Manager.':err.status===409?'Documents or invitation changed. Review again.':'Registration service unavailable or request unconfirmed.';}return false;}
  finally{clearTimeout(timeout);if(e===revision){busy.value=false;abort=null;}}}
 async function load(){clearReceipt();legal.value=null;await run(s=>service.legalNotice(s),n=>{legal.value=n;if(!n)error.value='Approved legal documents are not available.';},true);}
 async function accept(checked){if(checked!==true||!legal.value)return;const n=legal.value;await run(s=>service.registrationAccept(token,n,true,s),r=>keep(r));}
 async function google(){if(!releaseAccepted||!googleAccepted||busy.value||!currentReceipt()||!legal.value||!redirectTo)return false;
  return run(async()=>{if(!currentReceipt())throw Error('expired');try{storage.setItem(key,JSON.stringify({token,receipt,notice:legal.value}));}catch{throw Error('OAuth storage unavailable');}try{const response=await client.auth.signInWithOAuth({provider:'google',options:{redirectTo,queryParams:{prompt:'select_account'}}});if(response.error)throw Error('Google unavailable');return response.data;}catch(e){drop();throw e;}},()=>{});
 }
 async function emailCode(email){if(!releaseAccepted||!emailAccepted||!currentReceipt()||busy.value)return false;const value=String(email||'').trim().toLowerCase();if(value.length>254||!/^\S+@\S+\.\S+$/.test(value))return false;
  return run(async()=>{const response=await client.auth.signInWithOtp({email:value,options:{shouldCreateUser:true}});if(response.error)throw Error('Email unavailable');return true;},()=>{otpEmail=value;otpSent.value=true;});}
 async function verifyCode(code){if(!releaseAccepted||!emailAccepted||!currentReceipt()||!otpSent.value||!isEmailOtp(code))return false;const email=otpEmail;return run(async()=>{const response=await client.auth.verifyOtp({email,token:code,type:'email'});if(response.error)throw Error('Verification failed');return true;},()=>{otpSent.value=false;otpEmail='';});}
 return {legal,busy,error,accepted,hasInvite,otpSent,available:releaseAccepted||legalReadAccepted,registrationAvailable:releaseAccepted,googleAvailable:releaseAccepted&&googleAccepted&&Boolean(redirectTo),emailAvailable:releaseAccepted&&emailAccepted,begin,reset,restore,context,load,accept,google,emailCode,verifyCode,renew:()=>{revision++;abort?.abort();abort=null;busy.value=false;clearReceipt();legal.value=null;}};
}
