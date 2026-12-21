// AUTH-02 supersedes the earlier proposed client-side consent writer.
// Explicit exact-origin allowlist only (no wildcards): UX Live and canonical staging.
export const AUTH02_APPROVED_ORIGINS=Object.freeze([
 'https://sdl-ux-live.pages.dev',
 'https://sdl-staging.pages.dev'
]);
export function isApprovedAuthOrigin(origin=globalThis.location?.origin){
 return typeof origin==='string'&&AUTH02_APPROVED_ORIGINS.includes(origin);
}
export function resolveAuthRedirect(origin=globalThis.location?.origin){
 return isApprovedAuthOrigin(origin)?`${origin}/`:'';
}
export const CONSENT02_RELEASE_ACCEPTED=isApprovedAuthOrigin();
// Read-only staging integration accepted; legal notice pinning enforced on all approved origins.
export const AUTH02_LEGAL_READ_ACCEPTED=true;
export const AUTH02_NOTICE_VERSION='sdl-legal-v1.1-staging-20261217-r2';
export const AUTH02_NOTICE_DIGEST='80a6360b62d80a2ef28a298fd674440700488f29f4c45ef6934858446ea44957';
export function isFrozenNotice(n){return n?.version===AUTH02_NOTICE_VERSION&&n?.digest===AUTH02_NOTICE_DIGEST;}
export const AUTH02_GOOGLE_ACCEPTED=CONSENT02_RELEASE_ACCEPTED;
export const AUTH02_EMAIL_ACCEPTED=CONSENT02_RELEASE_ACCEPTED;
export const AUTH02_REDIRECT=resolveAuthRedirect()||'https://sdl-ux-live.pages.dev/';
const hex=/^[a-f0-9]{64}$/;
export const isSecret=value=>typeof value==='string'&&hex.test(value);
export function readNotice(value){
 if(!value||typeof value.version!=='string'||!value.version.trim()||value.version.length>100||!isSecret(value.digest)||typeof value.text!=='string'||!value.text.trim()||value.text.length>200000)return null;
 return {version:value.version,digest:value.digest,text:value.text};
}
export function readReceipt(value,now=Date.now()){
 const expires=Date.parse(value?.expires_at);
 if(!isSecret(value?.acceptance_token)||!Number.isFinite(expires)||expires<=now||expires>now+31*60000)return null;
 return {acceptance_token:value.acceptance_token,expires_at:value.expires_at};
}
export function readVideoResults(result,ids,requested){
 if(result?.linked!==true||!Array.isArray(result.player_ids)||result.player_ids.length!==ids.length||new Set(result.player_ids).size!==ids.length||!ids.every(id=>result.player_ids.includes(id))||!Array.isArray(result.video_results)||result.video_results.length!==ids.length||new Set(result.video_results.map(v=>v.player_id)).size!==ids.length||result.video_results.some(v=>!ids.includes(v.player_id)||!(requested?['authorized','already_authorized','review_in_settings']:['not_requested']).includes(v.status)))throw Error('Unexpected activation receipt');
 return {requested,reportedConsent:result.video_results.filter(v=>['authorized','already_authorized'].includes(v.status)).length,effectiveViewingVerified:false,review:result.video_results.filter(v=>v.status==='review_in_settings').length,total:ids.length};
}

// Auth may issue eight-digit codes; accept legacy six-digit codes too. The Auth server decides validity.
export const EMAIL_OTP_MAX_LENGTH=8;
export const EMAIL_OTP_PATTERN='[0-9]{6}([0-9]{2})?';
export const isEmailOtp=value=>typeof value==='string'&&/^(?:[0-9]{6}|[0-9]{8})$/.test(value);
