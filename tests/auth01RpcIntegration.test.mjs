import test from 'node:test';import assert from 'node:assert/strict';import {harness,user,deferred} from './helpers/appHarness.mjs';
import {createGuardianOnboardingService} from '../js/guardianOnboardingService.js';
import {normalizeInvitationPreview} from '../composables/useGuardianInvitation.js';
import {validateInvitationList} from '../components/AuthFamilyPanels.js';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',D='44444444-4444-4444-8444-444444444444',T='a'.repeat(64);
const invited={...user('invited'),email_confirmed_at:'2026-12-01'};
const payload={id:A,preview_id:B,email:invited.email,suggested_name:'Fictional parent',suggested_mobile:null,notice:{version:'fixture-only',digest:T,text:'Synthetic notice; not an approved live notice.'},players:[{id:C,name:'Fictional child',team:'Fixture club',jersey:'07',relationship:'parent'},{id:D,name:'Fictional sibling',team:'Fixture club',jersey:'11',relationship:'parent'}]};
payload.club={id:A,name:'Fixture club'};
const form={video:false,proposalId:A,confirmedPlayerIds:[C,D],profile:{fullName:'Fictional parent',preferredLanguage:'zh',mobile:null},privacyNoticeVersion:'fixture-only',guardianConfirmed:true,privacyAcknowledged:true};
async function pending(t,opts={}){
 const h=await harness(t,null,{invitationHash:'#guardian-invite='+T,...opts});if(opts.consent02Accepted){h.rows.sdl_auth_legal_notice=payload.notice;h.rows.sdl_auth_registration_accept={acceptance_token:'b'.repeat(64),expires_at:new Date(Date.now()+60000).toISOString()};await h.app.registration.load();await h.app.registration.accept(true);assert.equal(h.app.registration.accepted.value,true);}h.loginUser=invited;await h.app.signInAndLoad();assert.equal(h.replacedUrl,'/');assert.equal(h.app.pendingInvitation.value,true);assert.equal(h.app.pilotController.redemptionToken.value,'');return h;
}
test('manual invite entry is memory-only and never registers or grants access',async t=>{const h=await harness(t);h.app.inviteCode.value=T;h.app.inviteEmail.value=invited.email;h.app.redeemInvitation();assert.equal(h.app.authMethod.value,'email');assert.equal(h.app.inviteCode.value,'');assert.equal(h.app.guardianLinks.value.length,0);assert.equal(h.calls.length,0);});
test('new verified account without SDL profile can preview, absent notice fails closed',async t=>{
 const h=await harness(t,null,{invitationHash:'#guardian-invite='+T});h.loginUser=invited;h.queue('sdl_v5_account_context',{data:null,error:{code:'42501',message:'No active profile'}});await h.app.signInAndLoad();
 assert.equal(h.app.authUser.value.id,invited.id);assert.equal(h.app.accountContext.value,null);assert.equal(h.app.pendingInvitation.value,true);
 h.queue('sdl_auth_onboarding_preview_v2',{data:null,error:{code:'PT503',message:'secret details'}});await h.app.guardianInvitation.load();const c=h.app.guardianInvitation;
 assert.equal(c.proposal.value.status,'notice_unavailable');assert.equal(c.privacyNotice.value,null);assert.doesNotMatch(c.error.value,/secret details/);await c.complete(form);assert.equal(h.calls.filter(x=>x.rpc==='sdl_auth_onboarding_confirm_v2').length,0);
 await h.app.signOutAndClear();assert.equal(h.app.pendingInvitation.value,false);assert.equal(c.proposal.value,null);
});
test('wrong recipient, malformed notice and duplicate players do not reveal a proposal',()=>{assert.throws(()=>normalizeInvitationPreview(payload,'other@example.invalid'));assert.throws(()=>normalizeInvitationPreview({...payload,notice:null},invited.email));assert.throws(()=>normalizeInvitationPreview({...payload,players:[payload.players[0],payload.players[0]]},invited.email));assert.equal(normalizeInvitationPreview(payload,invited.email).children.length,2);});
test('recipient confirmation requires exact IDs, notice and both checks, uses new RPC and reloads account',async t=>{
 const h=await pending(t,{consent02Accepted:true}),c=h.app.guardianInvitation;h.rows.sdl_auth_onboarding_preview_v2=payload;await c.load();assert.equal(c.proposal.value.status,'verified');assert.equal(c.privacyNotice.value.version,'fixture-only');assert.equal(c.activationAvailable.value,true);await c.complete({...form,video:null});
 await c.complete({...form,guardianConfirmed:false});await c.complete({...form,confirmedPlayerIds:[C]});await c.complete({...form,proposalId:D});assert.equal(h.calls.filter(x=>x.rpc==='sdl_auth_onboarding_confirm_v2').length,0);
 h.rows.sdl_auth_onboarding_confirm_v2={linked:true,id:A,player_ids:[D,C],video_results:[{player_id:D,status:'not_requested'},{player_id:C,status:'not_requested'}]};await c.complete(form);
 const call=h.calls.find(x=>x.rpc==='sdl_auth_onboarding_confirm_v2');assert.ok(call);assert.equal(call.args.p_token,T);assert.equal(call.args.p_preview,B);assert.equal(call.args.p_acceptance,'b'.repeat(64));assert.equal(call.args.p_language,'zh-Hant');assert.equal(call.args.p_guardian,true);assert.equal(call.args.p_video,false);assert.equal(h.app.authUser.value.id,invited.id);assert.equal(h.app.pendingInvitation.value,false);assert.equal(c.proposal.value,null);assert.ok(h.calls.filter(x=>x.rpc==='sdl_v5_account_context').length>=2);
});
test('logout invalidates delayed preview and no private data returns',async t=>{const h=await pending(t,{consent02Accepted:true}),c=h.app.guardianInvitation,d=deferred();h.queue('sdl_auth_onboarding_preview_v2',d.promise);const p=c.load();await h.app.signOutAndClear();d.resolve({data:payload,error:null});await p;assert.equal(c.proposal.value,null);assert.equal(c.privacyNotice.value,null);assert.equal(h.app.pendingInvitation.value,false);});
test('recipient report uses the same verified preview and never confirms',async t=>{const h=await pending(t,{consent02Accepted:true}),c=h.app.guardianInvitation;h.rows.sdl_auth_onboarding_preview_v2=payload;await c.load();h.rows.sdl_auth_onboarding_report=null;await c.report('Fictional correction');const call=h.calls.find(x=>x.rpc==='sdl_auth_onboarding_report');assert.ok(call);assert.equal(call.args.p_preview,B);assert.equal(c.finished.value,true);assert.equal(c.proposal.value,null);assert.equal(h.calls.filter(x=>x.rpc==='sdl_auth_onboarding_confirm_v2').length,0);});
test('manager adapter sends issue/rotate via guardian-invitation-email Edge Function with strict 3-header CORS and zero RPC fallback',async()=>{
 const rpcCalls=[],fetchCalls=[];
 let delivery='accepted';
 const service=createGuardianOnboardingService({
  client:{
   auth:{getSession:async()=>({data:{session:{access_token:'jwt-token-123',user:{id:D}}},error:null})},
   rpc:(name,args)=>{rpcCalls.push({name,args});return Promise.resolve({data:[],error:null});}
  },
  captureSession:()=>({userId:D,v:1}),
  isCurrentSession:x=>x?.userId===D&&x?.v===1,
  fetchImpl:async(url,options)=>{
   fetchCalls.push({url,options,body:JSON.parse(options.body)});
   return new Response(JSON.stringify({id:A,token:T,revision:2,expires_at:'2026-12-25T00:00:00Z',delivery_status:delivery}),{status:200,headers:{'content-type':'application/json'}});
  }
 });
 const issued=await service.issue(A,[B,C],{name:'QA guardian',email:' QA@example.invalid ',relationship:'guardian',mobile:null});
 assert.equal(issued.delivery_status,'accepted');
 assert.equal(issued.token,T);
 await service.list(A);
 delivery='failed';
 const rotated=await service.rotate(B,2);
 assert.equal(rotated.delivery_status,'failed');
 await service.revoke(B,3);
 await service.guardianStatus(A,C);
 await service.requestReview(A,C,D,'Synthetic request');
 assert.equal(fetchCalls.length,2);
 assert.equal(fetchCalls[0].url,'https://wvurolqbjhuckkkjiiiv.supabase.co/functions/v1/guardian-invitation-email');
 assert.deepEqual(Object.keys(fetchCalls[0].options.headers).sort(),['Authorization','Content-Type','apikey']);
 assert.equal(fetchCalls[0].options.headers.Authorization,'Bearer jwt-token-123');
 assert.deepEqual(fetchCalls[0].body,{action:'issue',team_id:A,player_ids:[B,C],email:'qa@example.invalid',name:'QA guardian',relationship:'guardian',mobile:null});
 assert.deepEqual(fetchCalls[1].body,{action:'resend',invitation_id:B,revision:2});
 // No direct RPC fallback to sdl_auth_onboarding_issue or sdl_auth_onboarding_rotate
 assert.deepEqual(rpcCalls.map(c=>c.name),['sdl_auth_onboarding_list','sdl_auth_onboarding_revoke','sdl_auth_guardian_status','sdl_auth_request_guardian_review']);
 assert.equal(rpcCalls[1].args.p_revision,3);
 assert.throws(()=>service.issue(A,[B,B],{name:'QA',email:'qa@example.invalid',relationship:'parent'}));
 // Non-200 failure never falls back to direct RPC
 const failingService=createGuardianOnboardingService({
  client:{
   auth:{getSession:async()=>({data:{session:{access_token:'jwt-token-123'}},error:null})},
   rpc:(name)=>{rpcCalls.push({name});return Promise.resolve({data:null,error:null});}
  },
  captureSession:()=>1,
  isCurrentSession:x=>x===1,
  fetchImpl:async()=>new Response(JSON.stringify({error:'Denied'}),{status:403})
 });
 const beforeRpcCount=rpcCalls.length;
 await assert.rejects(()=>failingService.issue(A,[B],{name:'QA',email:'qa@example.invalid',relationship:'parent'}),err=>err.status===403);
 await assert.rejects(()=>failingService.rotate(B,1),err=>err.status===403);
 assert.equal(rpcCalls.length,beforeRpcCount);
});
test('list shape validates states and does not expose server token fields',()=>{const row={id:A,status:'pending',revision:1,players:[{id:B,name:'QA'}],token:T};const [v]=validateInvitationList([row]);assert.equal(v.token,undefined);assert.throws(()=>validateInvitationList([{...row,status:'unexpected'}]));assert.throws(()=>validateInvitationList([row,row]));});

test('release hold blocks confirmation even with valid synthetic v1.1 bundle',async t=>{const h=await pending(t),c=h.app.guardianInvitation;h.rows.sdl_auth_onboarding_preview_v2=payload;await c.load();assert.equal(c.activationAvailable.value,false);await c.complete(form);assert.equal(h.calls.filter(x=>x.rpc==='sdl_auth_onboarding_confirm_v2').length,0);});
