// CONSENT-02 candidate. Release hold: no legal approval or backend acceptance yet.
// Do not change this constant until both gates are recorded and owner approves release.
export const CONSENT02_RELEASE_ACCEPTED=false;
export const VIDEO_CONSENT_POLICY='sdl004-clubhouse-view-download-v2';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest=/^[0-9a-f]{64}$/;
const nonempty=s=>typeof s==='string'&&s.trim().length>0;
const documentReady=d=>d?.version==='1.1'&&nonempty(d.text)&&d.text.length<=50000&&digest.test(d.digest??'');
// Proposed server contract: one immutable combined notice binds BOTH documents
// and guardian declaration. Existing confirm RPC may only be reused after SDL-004
// accepts this canonical mapping and audit receipt as proof of both acceptances.
export function combinedLegalText(bundle){return ['Terms of Service',bundle.terms.text,'Privacy Policy',bundle.privacy.text,'Guardian declaration',bundle.guardian_declaration].join('\n\n');}
export function readLegalBundle(preview){
 const b=preview?.legal_bundle,n=preview?.notice;
 if(b?.version!=='1.1'||!documentReady(b.terms)||!documentReady(b.privacy)||!nonempty(b.guardian_declaration)||!nonempty(n?.version)||!digest.test(n?.digest??'')||b.notice_version!==n.version||b.notice_digest!==n.digest||n.text!==combinedLegalText(b))return null;
 return {version:b.version,terms:{...b.terms},privacy:{...b.privacy},guardianDeclaration:b.guardian_declaration,noticeVersion:n.version,noticeDigest:n.digest};
}
// No name-based scoping. Options come from server-verified invitation preview,
// and only apply to the exact invited player/athlete/club/enrollment generation.
export function readVideoOptions(preview){
 const p=preview?.video_sharing_policy,rows=preview?.video_sharing_options;
 if(p?.version!==VIDEO_CONSENT_POLICY||!nonempty(p.text)||!Array.isArray(rows)||rows.length>10||!Array.isArray(preview.players))return {policy:null,options:[]};
 const seen=new Set(),result=[];
 for(const v of rows){
  const player=preview.players.find(c=>c.id===v.player_id);
  if(!player||seen.has(v.player_id)||![v.player_id,v.athlete_id,v.organization_id,v.generation].every(id=>uuid.test(id??''))||!nonempty(v.organization_name))return {policy:null,options:[]};
  seen.add(v.player_id);
  result.push({playerId:v.player_id,athleteId:v.athlete_id,organizationId:v.organization_id,organizationName:v.organization_name,generation:v.generation,playerName:player.name});
 }
 return {policy:{version:p.version,text:p.text},options:result};
}
export function collectVideoIntents(preview,payload){
 const selected=payload?.videoSharingPlayerIds;
 if(!Array.isArray(selected)||selected.length>10||new Set(selected).size!==selected.length)throw Error('Invalid optional sharing selection');
 if(!selected.length)return [];
 const {policy,options}=readVideoOptions(preview);
 if(!policy||payload.videoSharingPolicyVersion!==policy.version||selected.some(id=>!options.some(o=>o.playerId===id)||!payload.confirmedPlayerIds.includes(id)))throw Error('Sharing scope changed. Review your invitation.');
 return options.filter(o=>selected.includes(o.playerId)).map(o=>({...o,policyVersion:policy.version}));
}
// Reuse existing mediaConsent/setMediaConsent service only AFTER confirmed
// association + reloaded verified family context. Never publish, withdraw an
// existing consent because a box was unchecked, or retry an uncertain write.
export async function applyConfirmedVideoIntents({releaseAccepted=false,auth,service,receipt,intents=[],getPlayers,scopeCurrent=()=>true,signal}){
 const result={requested:intents.length,active:0,unconfirmed:0};
 const identity=auth.captureIdentity();
 const current=()=>releaseAccepted&&scopeCurrent()&&!signal?.aborted&&auth.isCurrentIdentity(identity)&&auth.authReady.value&&!auth.authError.value&&auth.accountContext.value?.user_id===identity.userId&&auth.accountContext.value?.roles.includes('guardian');
 if(!receipt||receipt.linked!==true||!Array.isArray(receipt.player_ids)||!current()){result.unconfirmed=intents.length;return result;}
 for(const intent of intents){
  const eligible=()=>current()&&receipt.player_ids.includes(intent.playerId)&&getPlayers().some(p=>p.id===intent.playerId&&p.athlete_id===intent.athleteId)&&auth.guardianLinks.value.some(l=>l.athlete_id===intent.athleteId&&l.status==='verified');
  const matches=s=>s?.player_id===intent.playerId&&s.generation===intent.generation&&s.organization_name===intent.organizationName&&(!s.organization_id||s.organization_id===intent.organizationId)&&s.policy_version===intent.policyVersion&&intent.policyVersion===VIDEO_CONSENT_POLICY&&typeof s.active==='boolean'&&typeof s.can_accept==='boolean';
  if(!eligible()){result.unconfirmed++;continue;}
  try{
   const status=await service.mediaConsent(intent.playerId,{signal});
   if(!eligible()||!matches(status)){result.unconfirmed++;continue;}
   if(status.active){result.active++;continue;}
   if(!status.can_accept){result.unconfirmed++;continue;}
   const changed=await service.setMediaConsent(intent.playerId,intent.generation,true,{signal});
   if(!eligible()||!matches(changed)||!changed.active){result.unconfirmed++;continue;}
   result.active++;
  }catch{result.unconfirmed++;}
 }
 return result;
}
