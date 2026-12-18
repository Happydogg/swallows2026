// AUTH-02 candidate: exact PR #31 contracts + isolated guardian-invitation-email Edge Function.
// No automatic v1 or direct issue/rotate RPC fallback.
import {CONSENT02_RELEASE_ACCEPTED,AUTH02_LEGAL_READ_ACCEPTED,isFrozenNotice,readNotice,readReceipt,isEmailOtp} from './onboardingConsent02.js';
export const STAGING_INVITE_EMAIL_ENDPOINT = 'https://wvurolqbjhuckkkjiiiv.supabase.co/functions/v1/guardian-invitation-email';
export const STAGING_PUBLISHABLE_KEY = 'sb_publishable_R1r3lQZp11V3oA-pbRDiKg_GohLWsen';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const tokenPattern = /^[0-9a-f]{64}$/;
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const normalizeEmail = value => {
  const s = String(value ?? '').trim().toLowerCase();
  if (s.length > 254 || !emailPattern.test(s)) throw new Error('Enter a valid email.');
  return s;
};
const id = value => { if (!uuid.test(String(value ?? ''))) throw new Error('Invalid identifier.'); return value; };
const token = value => { if (!tokenPattern.test(String(value ?? ''))) throw new Error('Invalid invitation.'); return value; };
const text = (value,max) => { const s=String(value??'').trim();if(!s||s.length>max)throw new Error('Check the required field.');return s; };
const mobile = value => { if(value==null||value==='')return null;if(!/^\+[1-9][0-9]{7,14}$/.test(value))throw new Error('Use an international number.');return value; };
const ids = values => {if(!Array.isArray(values)||values.length<1||values.length>10||new Set(values).size!==values.length)throw new Error('Select 1–10 distinct players.');return values.map(id);};
const statusMessages = {
  400:'Check the invitation fields or confirmation.',
  401:'Verify your sign-in again.',
  403:'Invitation unavailable or access denied.',
  409:'Invitation changed; refresh or request a new link.',
  410:'Invitation expired, revoked or requires reissue.',
  429:'Too many requests; try later.',
  503:'Onboarding is unavailable.'
};
const errorFor = error => {
 const code=String(error?.code??'');
 const status=({'42501':403,PT409:409,PT410:410,PT429:429,PT503:503,'22023':400,PGRST301:401})[code]||503;
 return Object.assign(new Error(statusMessages[status]),{status,code});
};
const inviteHttpError = status => {
 const normalized = [400,401,403,409,410,429].includes(status) ? status : 503;
 const message = normalized === 503
   ? 'Unable to confirm invitation issue. Refresh the invitation list before retrying.'
   : statusMessages[normalized];
 return Object.assign(new Error(message), { status: normalized });
};

export function createGuardianOnboardingService({
  client,
  captureSession,
  isCurrentSession,
  releaseAccepted = CONSENT02_RELEASE_ACCEPTED,
  legalReadAccepted = AUTH02_LEGAL_READ_ACCEPTED,
  inviteEmailEndpoint = STAGING_INVITE_EMAIL_ENDPOINT,
  publishableKey = STAGING_PUBLISHABLE_KEY,
  fetchImpl = (...args) => globalThis.fetch(...args)
}) {
 if (!client?.rpc || typeof captureSession!=='function'||typeof isCurrentSession!=='function')throw new Error('Verified session adapter required.');
 const endpointUrl = new URL(inviteEmailEndpoint);
 if (endpointUrl.protocol !== 'https:' || endpointUrl.hash || endpointUrl.search || endpointUrl.username || endpointUrl.password || typeof publishableKey !== 'string' || !publishableKey.trim()) {
  throw new Error('Invalid invitation email endpoint configuration.');
 }
 async function rpc(name,args,signal) {
  const identity=captureSession();
  if(!identity||!isCurrentSession(identity)||signal?.aborted)throw new DOMException('Session changed','AbortError');
  let request=client.rpc(name,args);
  if(signal&&typeof request.abortSignal==='function')request=request.abortSignal(signal);
  const {data,error}=await request;
  if(signal?.aborted||!isCurrentSession(identity))throw new DOMException('Session changed','AbortError');
  if(error)throw errorFor(error);
  return data;
 }
 // Direct POST fetch to guardian-invitation-email Edge Function.
 // Sends ONLY Authorization, apikey, Content-Type to satisfy strict Edge Function CORS.
 // Never falls back to direct issue/rotate RPCs or retries automatically.
 async function inviteEmail(payload, signal) {
  const identity = captureSession();
  if (!identity || !isCurrentSession(identity) || signal?.aborted) throw new DOMException('Session changed', 'AbortError');
  if (typeof client?.auth?.getSession !== 'function') throw inviteHttpError(401);
  const sessionResult = await client.auth.getSession();
  if (signal?.aborted || !isCurrentSession(identity)) throw new DOMException('Session changed', 'AbortError');
  const session = sessionResult?.data?.session;
  if (sessionResult?.error || !session?.access_token || typeof session.access_token !== 'string' || /\s/.test(session.access_token)) {
   throw inviteHttpError(401);
  }
  if (identity?.userId && session?.user?.id && session.user.id !== identity.userId) {
   throw new DOMException('Session changed', 'AbortError');
  }
  let response;
  try {
   response = await fetchImpl(endpointUrl.href, {
    method: 'POST',
    headers: {
     Authorization: 'Bearer ' + session.access_token,
     apikey: publishableKey,
     'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload),
    signal,
    redirect: 'error',
    credentials: 'omit',
    cache: 'no-store'
   });
  } catch (cause) {
   if (signal?.aborted || cause?.name === 'AbortError' || !isCurrentSession(identity)) {
    throw new DOMException('Session changed', 'AbortError');
   }
   throw inviteHttpError(503);
  }
  if (signal?.aborted || !isCurrentSession(identity)) throw new DOMException('Session changed', 'AbortError');
  if (!response?.ok) throw inviteHttpError(response?.status);
  let data;
  try { data = await response.json(); } catch { throw inviteHttpError(503); }
  if (signal?.aborted || !isCurrentSession(identity)) throw new DOMException('Session changed', 'AbortError');
  if (!uuid.test(data?.id ?? '') || !tokenPattern.test(data?.token ?? '') || !Number.isSafeInteger(data?.revision) ||
      typeof data?.expires_at !== 'string' || !data.expires_at || !['accepted', 'failed'].includes(data?.delivery_status)) {
   throw inviteHttpError(503);
  }
  return {
   id: data.id,
   token: data.token,
   revision: data.revision,
   expires_at: data.expires_at,
   delivery_status: data.delivery_status
  };
 }
 function gate(){if(!releaseAccepted)throw Object.assign(Error('Registration release is on hold.'),{status:503});}
 async function publicRpc(name,args,signal){if(name!=='sdl_auth_legal_notice'||!legalReadAccepted)gate();if(signal?.aborted)throw new DOMException('Cancelled','AbortError');let request=client.rpc(name,args);if(signal&&typeof request.abortSignal==='function')request=request.abortSignal(signal);const {data,error}=await request;if(signal?.aborted)throw new DOMException('Cancelled','AbortError');if(error)throw errorFor(error);return data;}
 const rotate = (invite,revision,signal)=>{
  if(!Number.isSafeInteger(revision)||revision<0)throw new Error('Invalid invitation revision.');
  return inviteEmail({action:'resend',invitation_id:id(invite),revision},signal);
 };
 return {
  issue:(team,players,form,signal)=>{
   if(!['parent','guardian'].includes(form?.relationship))throw new Error('Choose a relationship.');
   return inviteEmail({
    action:'issue',
    team_id:id(team),
    player_ids:ids(players),
    email:normalizeEmail(form.email),
    name:text(form.name,120),
    relationship:form.relationship,
    mobile:mobile(form.mobile)
   },signal);
  },
  list:(team,after=null,signal)=>rpc('sdl_auth_onboarding_list',{p_team:id(team),p_limit:50,p_after:after==null?null:id(after)},signal),
  rotate,
  resend:rotate,
  revoke:(invite,revision,signal)=>rpc('sdl_auth_onboarding_revoke',{p_id:id(invite),p_revision:revision},signal),
  legalNotice:signal=>publicRpc('sdl_auth_legal_notice',{},signal).then(readNotice).then(n=>(globalThis.location?.origin==='https://sdl-ux-live.pages.dev'||!releaseAccepted)?(isFrozenNotice(n)?n:null):n),
  registrationAccept:(invitation,notice,accepted,signal)=>{
   const n=readNotice(notice);if(!n||accepted!==true)throw Error('Accept the current legal documents.');
   return publicRpc('sdl_auth_registration_accept',{p_token:token(invitation),p_version:n.version,p_digest:n.digest,p_accept:true},signal).then(v=>{const receipt=readReceipt(v);if(!receipt)throw Error('Invalid registration receipt');return receipt;});
  },
  preview:(invitation,acceptance,signal)=>{gate();return rpc('sdl_auth_onboarding_preview_v2',{p_token:token(invitation),p_acceptance:token(acceptance)},signal);},
  confirm:(invitation,acceptance,preview,players,form,signal)=>{
   gate();if(form.guardian!==true||typeof form.video!=='boolean')throw Error('Explicit guardian and video choices required.');
   if(!['en','zh-Hant','zh-Hans','ja'].includes(form.language))throw Error('Choose a supported language.');
   return rpc('sdl_auth_onboarding_confirm_v2',{p_token:token(invitation),p_acceptance:token(acceptance),p_preview:id(preview.preview_id),p_players:ids(players),p_guardian:true,p_name:text(form.name,120),p_language:form.language,p_mobile:mobile(form.mobile),p_video:form.video},signal);
  },
  accountLegalStatus:signal=>{if(!legalReadAccepted)gate();return rpc('sdl_auth_account_legal_status',{},signal);},
  accountLegalAccept:(notice,accepted,signal)=>{gate();const n=readNotice(notice);if(!n||accepted!==true)throw Error('Accept the current legal documents.');return rpc('sdl_auth_account_legal_accept',{p_version:n.version,p_digest:n.digest,p_accept:true},signal);},
  report:(invitation,preview,reason,signal)=>rpc('sdl_auth_onboarding_report',{p_token:token(invitation),p_preview:id(preview.preview_id),p_reason:text(reason,500)},signal),
  guardianStatus:(team,player,signal)=>rpc('sdl_auth_guardian_status',{p_team:id(team),p_player:id(player)},signal),
  requestReview:(team,player,guardian,reason,signal)=>rpc('sdl_auth_request_guardian_review',{p_team:id(team),p_player:id(player),p_guardian:id(guardian),p_reason:text(reason,500)},signal)
 };
}
// No SDK secrets, token persistence, redirects to arbitrary origins, or provider
// identity merges. Mount only after hosted Auth configuration and security UAT.
export function createPilotAuthMethods({client,redirectTo,approvedRedirects}) {
 if(!approvedRedirects?.includes(redirectTo)||!/^https:\/\//.test(redirectTo)||new URL(redirectTo).hash)throw new Error('Unapproved Auth redirect.');
 const check = async promise => {const r=await promise;if(r.error)throw new Error('Authentication could not be completed. Check your details and try again.');return r.data;};
 async function verified(expectedId) {
  const {user}=await check(client.auth.getUser());
  if(!user?.id||!user.email||!user.email_confirmed_at||(expectedId&&user.id!==expectedId))throw new Error('Verify your account again.');
  return user;
 }
 return {
  google:()=>check(client.auth.signInWithOAuth({provider:'google',options:{redirectTo,queryParams:{prompt:'select_account'}}})),
  password:(email,password)=>check(client.auth.signInWithPassword({email:normalizeEmail(email),password})),
  emailCode:(email,invited=false)=>check(client.auth.signInWithOtp({email:normalizeEmail(email),options:{shouldCreateUser:invited===true}})),
  verifyCode:(email,code)=>{if(!isEmailOtp(String(code)))throw new Error('Enter the full 6- or 8-digit email code.');return check(client.auth.verifyOtp({email:normalizeEmail(email),token:String(code),type:'email'}));},
  recover:email=>check(client.auth.resetPasswordForEmail(normalizeEmail(email),{redirectTo})),
  setPassword:async(expectedId,password)=>{
   id(expectedId);await verified(expectedId);
   if(typeof password!=='string'||password.length<12)throw new Error('Use at least 12 characters.');
   return check(client.auth.updateUser({password}));
  },
  // Existing signed-in account only. Native Supabase identity-linking settings
  // and same-UID callback verification must pass staging tests before exposure.
  linkGoogle:async expectedId=>{id(expectedId);await verified(expectedId);return check(client.auth.linkIdentity({provider:'google',options:{redirectTo,queryParams:{prompt:'select_account'}}}));},
  verifyLinkedUser:expectedId=>{id(expectedId);return verified(expectedId);}
 };
}
