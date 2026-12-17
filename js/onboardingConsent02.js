// AUTH-02 supersedes the earlier proposed client-side consent writer.
// Hold all new registration and provider calls until coordinated release approval.
export const CONSENT02_RELEASE_ACCEPTED=false;
export const AUTH02_GOOGLE_ACCEPTED=false;
export const AUTH02_EMAIL_ACCEPTED=false;
export const AUTH02_REDIRECT='https://sdl-ux-live.pages.dev/';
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
