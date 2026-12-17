// SDL-004-AUTH-01 candidate adapter for SDL-UX-003. Not mounted.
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
const errorFor = error => {
 const code=String(error?.code??'');
 const status=({'42501':403,PT409:409,PT410:410,PT429:429,PT503:503,'22023':400,PGRST301:401})[code]||503;
 return Object.assign(new Error(({400:'Check the invitation fields or confirmation.',401:'Verify your sign-in again.',403:'Invitation unavailable or access denied.',409:'Invitation changed; refresh or request a new link.',410:'Invitation expired, revoked or requires reissue.',429:'Too many requests; try later.',503:'Onboarding is unavailable.'})[status]),{status,code});
};
export function createGuardianOnboardingService({client,captureSession,isCurrentSession}) {
 if (!client?.rpc || typeof captureSession!=='function'||typeof isCurrentSession!=='function')throw new Error('Verified session adapter required.');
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
 return {
  issue:(team,players,form,signal)=>{
   if(!['parent','guardian'].includes(form.relationship))throw new Error('Choose a relationship.');
   return rpc('sdl_auth_onboarding_issue',{p_team:id(team),p_players:ids(players),p_email:normalizeEmail(form.email),p_name:text(form.name,120),p_relationship:form.relationship,p_mobile:mobile(form.mobile)},signal);
  },
  list:(team,after=null,signal)=>rpc('sdl_auth_onboarding_list',{p_team:id(team),p_limit:50,p_after:after==null?null:id(after)},signal),
  rotate:(invite,revision,signal)=>rpc('sdl_auth_onboarding_rotate',{p_id:id(invite),p_revision:revision},signal),
  revoke:(invite,revision,signal)=>rpc('sdl_auth_onboarding_revoke',{p_id:id(invite),p_revision:revision},signal),
  preview:(invitation,signal)=>rpc('sdl_auth_onboarding_preview',{p_token:token(invitation)},signal),
  confirm:(invitation,preview,players,form,signal)=>{
   if(form.privacy!==true||form.guardian!==true)throw new Error('Confirm the required notice and guardian declaration.');
   if(!['en','zh-Hant','zh-Hans','ja'].includes(form.language))throw new Error('Choose a supported language.');
   if(!tokenPattern.test(preview?.notice?.digest??''))throw new Error('Refresh the invitation.');
   return rpc('sdl_auth_onboarding_confirm',{p_token:token(invitation),p_preview:id(preview.preview_id),p_players:ids(players),p_notice_version:text(preview.notice.version,100),p_notice_digest:preview.notice.digest,p_privacy:true,p_guardian:true,p_name:text(form.name,120),p_language:form.language,p_mobile:mobile(form.mobile)},signal);
  },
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
  verifyCode:(email,code)=>{if(!/^\d{6}$/.test(String(code)))throw new Error('Enter the six-digit email code.');return check(client.auth.verifyOtp({email:normalizeEmail(email),token:String(code),type:'email'}));},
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

// AUTH-02 candidate adapter. Existing issue/list/rotate/revoke/report methods
// remain compatible. Only mount this version with the coordinated v2 release.
// No legacy redemption fallback; no automatic persistence of bearer secrets.
export function createGuardianRegistrationService({client,captureSession,isCurrentSession}) {
 if(!client?.rpc||typeof captureSession!=='function'||typeof isCurrentSession!=='function')throw new Error('Session adapter required.');
 async function rpc(name,args,signal,requireSession=true) {
  const identity=captureSession();
  if((requireSession&&!identity)||!isCurrentSession(identity)||signal?.aborted)throw new DOMException('Session changed','AbortError');
  let request=client.rpc(name,args);
  if(signal&&typeof request.abortSignal==='function')request=request.abortSignal(signal);
  const {data,error}=await request;
  if(signal?.aborted||!isCurrentSession(identity))throw new DOMException('Session changed','AbortError');
  if(error)throw errorFor(error);
  return data;
 }
 const noticeArgs=(notice,accepted)=>{
  if(accepted!==true||!tokenPattern.test(notice?.digest??''))throw new Error('Accept the current legal documents.');
  return {p_version:text(notice.version,100),p_digest:notice.digest,p_accept:true};
 };
 return {
  legalNotice:signal=>rpc('sdl_auth_legal_notice',{},signal,false),
  acceptRegistration:(invitation,notice,accepted,signal)=>rpc('sdl_auth_registration_accept',{p_token:token(invitation),...noticeArgs(notice,accepted)},signal,false),
  preview:(invitation,acceptance,signal)=>rpc('sdl_auth_onboarding_preview_v2',{p_token:token(invitation),p_acceptance:token(acceptance)},signal),
  confirm:(invitation,acceptance,preview,players,form,signal)=>{
   if(form.guardian!==true||typeof form.video!=='boolean')throw new Error('Confirm guardian authority and an explicit sharing choice.');
   if(!['en','zh-Hant','zh-Hans','ja'].includes(form.language))throw new Error('Choose a supported language.');
   return rpc('sdl_auth_onboarding_confirm_v2',{p_token:token(invitation),p_acceptance:token(acceptance),p_preview:id(preview.preview_id),p_players:ids(players),p_guardian:true,p_name:text(form.name,120),p_language:form.language,p_mobile:mobile(form.mobile),p_video:form.video},signal);
  },
  accountLegalStatus:signal=>rpc('sdl_auth_account_legal_status',{},signal),
  acceptAccountLegal:(notice,accepted,signal)=>rpc('sdl_auth_account_legal_accept',noticeArgs(notice,accepted),signal)
 };
}
