import test from 'node:test';
import assert from 'node:assert/strict';
import {workerHarness,PLAYER,OTHER,VIDEO,ORIGIN,bytes} from './helpers/workerHarness.mjs';
const upload=`/v2/submissions?player_id=${PLAYER}&category=pitching`;
async function h(role='parent'){const h=await workerHarness(role);Object.assign(h.env,{SUBMISSIONS_ENABLED:'true',MEDIA_UPLOAD_ENABLED:'true',
 MEDIA_REVIEW_ENABLED:'true',MEDIA_PUBLICATION_ENABLED:'true'});return h;}
test('complete package keeps v2 disabled by default and retires v1 private routes',async()=>{
 const x=await h();delete x.env.SUBMISSIONS_ENABLED;
 assert.equal((await x.packaged.fetch(x.request('/v2/capabilities'),x.env)).status,503);assert.equal(x.calls.length,0);
 x.seed();assert.equal((await x.packaged.fetch(x.request(`/v1/media/${VIDEO}`),x.env)).status,410);
});
test('complete package preflight admits idempotency headers and denies other origins',async()=>{
 const x=await h();const r=await x.packaged.fetch(x.request('/v2/submissions',{method:'OPTIONS',auth:false}),x.env);
 assert.equal(r.status,204);assert.match(r.headers.get('Access-Control-Allow-Headers'),/Idempotency-Key/);
 assert.equal((await x.packaged.fetch(x.request('/v2/capabilities',{origin:'https://example.invalid'}),x.env)).status,403);
});
test('capability negotiation requires both current session and exact database revision',async()=>{
 const x=await h();let r=await x.packaged.fetch(x.request('/v2/capabilities'),x.env);assert.equal(r.status,200);
 assert.equal((await r.json()).revision,'sdl004-club-enrollment-v2');x.revision='old';assert.equal((await x.packaged.fetch(x.request('/v2/capabilities'),x.env)).status,503);
 x.revision='sdl004-club-enrollment-v2';x.revoked=true;assert.equal((await x.packaged.fetch(x.request('/v2/capabilities'),x.env)).status,401);
});
test('completed idempotency receipt is returned without another object write',async()=>{
 const x=await h();x.completed=true;const r=await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env);
 assert.equal(r.status,201);assert.equal((await r.json()).id,VIDEO);assert.equal(x.writes,0);
});
test('reservation conflicts return 409 and do not write R2',async()=>{
 const x=await h();x.conflict=true;assert.equal((await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env)).status,409);assert.equal(x.writes,0);
});
test('new upload uses one reserved server ID and never deletes objects on uncertain commit',async()=>{
 const x=await h();let r=await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env);assert.equal(r.status,201);assert.equal(x.writes,1);
 assert.ok(x.objects.has(`pilot/${PLAYER}/${VIDEO}.mp4`));x.failMetadata=true;
 r=await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env);assert.equal(r.status,503);assert.equal(x.deletes,0);
});
test('missing idempotency key fails validation before any object write',async()=>{
 const x=await h();const request=x.request(upload,{method:'POST',body:bytes});request.headers.delete('Idempotency-Key');
 assert.equal((await x.packaged.fetch(request,x.env)).status,400);assert.equal(x.writes,0);
});
test('direct unauthorized player and self-review calls fail closed',async()=>{
 const x=await h();assert.equal((await x.packaged.fetch(x.request(upload.replace(PLAYER,OTHER),{method:'POST',body:bytes}),x.env)).status,403);
 x.role='coach';x.selfReview=true;assert.equal((await x.packaged.fetch(x.request(`/v2/submissions/${VIDEO}/review`,{method:'POST',body:JSON.stringify({decision:'approved',note:''}),contentType:'application/json'}),x.env)).status,403);
});
test('revoked session is rejected even if Auth user endpoint still returns a user',async()=>{
 const x=await h();x.revoked=true;assert.equal((await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env)).status,401);assert.equal(x.writes,0);
});

test('old per-video consent and upload sharing parameters fail closed',async()=>{
 const x=await h();const r=await x.packaged.fetch(x.request(upload+'&share_with_team=true&team_ids='+OTHER,{method:'POST',body:bytes}),x.env);assert.equal(r.status,400);assert.equal(x.writes,0);
 assert.equal((await x.packaged.fetch(x.request(`/v2/submissions/${VIDEO}/consent`,{method:'POST',body:'{}',contentType:'application/json'}),x.env)).status,404);
});
test('standing club consent forwards guardian token, enrollment generation and policy only',async()=>{
 const x=await h();const r=await x.packaged.fetch(x.request(`/v2/club-enrollments/${VIDEO}/consent`,{method:'POST',body:JSON.stringify({accept:true,generation:OTHER,policy_version:'sdl004-clubhouse-v1',guardian:'forged'}),contentType:'application/json'}),x.env);
 assert.equal(r.status,200);const call=x.calls.find(c=>c.url.endsWith('/sdl_004_club_consent'));assert.equal(call.init.headers.Authorization,'Bearer synthetic');assert.equal(call.init.headers.apikey,x.env.SUPABASE_PUBLISHABLE_KEY);
 assert.deepEqual(JSON.parse(call.init.body),{p_enrollment:VIDEO,p_generation:OTHER,p_accept:true,p_policy_version:'sdl004-clubhouse-v1'});
});
test('coaches cannot forge club consent, enrollment or recording permission via the Worker',async()=>{
 const x=await h('coach');for(const[path,body]of [[`/v2/club-enrollments/${VIDEO}/consent`,{accept:true,generation:OTHER,policy_version:'sdl004-clubhouse-v1'}],
 ['/v2/club-enrollments',{athlete_id:PLAYER,organization_id:OTHER,status:'active'}],[`/v2/club-enrollments/${VIDEO}/recording`,{allowed:true,permission_ref:'forged'}]])
 assert.equal((await x.packaged.fetch(x.request(path,{method:'POST',body:JSON.stringify(body),contentType:'application/json'}),x.env)).status,403);
});
// REG-01: legacy publication is deliberately held; do not re-enable it for old tests.
test('held legacy publication denies malformed and valid requests even after approval and consent',async()=>{
 const x=await h('coach');
 for(const approved of [false,true]){
  x.approved=approved;x.consent=approved;
  for(const subjects of [[],[PLAYER,OTHER],[PLAYER]]){
   const r=await x.packaged.fetch(x.request(`/v2/submissions/${VIDEO}/publish`,{method:'POST',body:JSON.stringify({team_ids:[OTHER],subject_athletes:subjects}),contentType:'application/json'}),x.env);
   assert.equal(r.status,503);assert.equal((await r.json()).code,'media_disabled');
  }
 }
 assert.equal(x.calls.some(c=>/\/(sdl_004_publish_submission|sdl_v5_set_media_publication)$/.test(c.url)),false);
 assert.equal(x.writes,0);assert.equal(x.deletes,0);
});
test('obsolete legacy standing consent policy remains invalid before consent RPC',async()=>{
 const x=await h('coach');
 const r=await x.packaged.fetch(x.request(`/v2/club-enrollments/${VIDEO}/consent`,{method:'POST',body:JSON.stringify({accept:true,generation:OTHER,policy_version:'old'}),contentType:'application/json'}),x.env);
 assert.equal(r.status,400);
 assert.equal(x.calls.some(c=>c.url.endsWith('/sdl_004_club_consent')),false);
});
// Synthetic responses model the current narrow database contract only. These tests
// check Worker validation/forwarding/denial, not PostgreSQL authorization itself.
const currentPolicy='sdl004-clubhouse-view-download-v2';
async function sharingHarness(){
 const x=await h('coach');x.env.MEDIA_CONSENT_ENABLED='true';
 x.approved=false;x.consent=false;x.singleSubject=false;
 x.rpcOverride=(rpc,body)=>{
  if(rpc==='sdl_004_session_active')return Response.json(!x.revoked);
  if(rpc==='sdl_004_submission_contract')return Response.json({revision:'sdl004-club-enrollment-v2',rbacVersion:5,mediaRevision:'v5.1-clean-start',mediaPublicationRevision:'team-publication-v1',mediaConsentRevision:currentPolicy});
  if(rpc==='sdl_v5_set_media_publication'){
   const scope=['coach','admin'].includes(x.role)&&body.p_id===VIDEO&&body.p_team===OTHER;
   const permitted=scope&&(!body.p_publish||(x.approved&&x.consent&&x.singleSubject));
   return permitted?Response.json(true):new Response(null,{status:403});
  }
  if(rpc==='sdl_v5_set_media_consent')return x.role==='parent'&&body.p_player===PLAYER&&body.p_generation===OTHER?Response.json({active:body.p_accept}):new Response(null,{status:403});
  assert.fail('Unexpected RPC in current sharing contract: '+rpc);
 };
 return x;
}
const post=(x,path,body)=>x.packaged.fetch(x.request(path,{method:'POST',body:JSON.stringify(body),contentType:'application/json'}),x.env);
test('current consent and single-team publication reject malformed input before mutation RPC',async()=>{
 const x=await sharingHarness();x.role='parent';
 for(const body of [{accept:true,generation:OTHER},{accept:true,generation:OTHER,policy_version:'sdl004-clubhouse-v1'},{accept:true,generation:OTHER,policy_version:'old'},{accept:true,generation:'invalid',policy_version:currentPolicy}]){
  assert.equal((await post(x,`/v2/media/consent?player_id=${PLAYER}`,body)).status,400);
 }
 x.role='coach';
 for(const body of [{},{team_id:'invalid'},{team_ids:[OTHER],subject_athletes:[]},{team_ids:[OTHER],subject_athletes:[PLAYER,OTHER]},{team_id:[PLAYER,OTHER]}]){
  assert.equal((await post(x,`/v2/media/${VIDEO}/publish`,body)).status,400);
 }
 assert.equal(x.calls.some(c=>/\/(sdl_v5_set_media_consent|sdl_v5_set_media_publication|sdl_004_publish_submission)$/.test(c.url)),false);
});
test('current publication forwards caller JWT and exact narrow scope, propagates authorization denials and receipts',async()=>{
 const x=await sharingHarness();const publish=()=>post(x,`/v2/media/${VIDEO}/publish`,{team_id:OTHER});
 assert.equal((await publish()).status,403);x.approved=true;
 assert.equal((await publish()).status,403);x.consent=true;
 assert.equal((await publish()).status,403);x.singleSubject=true;
 for(const role of ['parent','manager','teammate','platform_admin']){x.role=role;assert.equal((await publish()).status,403);}
 x.role='coach';assert.equal((await post(x,`/v2/media/${VIDEO}/publish`,{team_id:PLAYER})).status,403);
 const r=await publish();assert.equal(r.status,200);assert.deepEqual(await r.json(),{updated:true,published:true});
 const call=x.calls.filter(c=>c.url.endsWith('/sdl_v5_set_media_publication')).at(-1);
 assert.equal(call.init.headers.Authorization,'Bearer synthetic');assert.equal(call.init.headers.apikey,x.env.SUPABASE_PUBLISHABLE_KEY);
 assert.deepEqual(JSON.parse(call.init.body),{p_id:VIDEO,p_team:OTHER,p_publish:true});
 // Unpublication must remain possible for authorized staff after consent withdrawal.
 x.consent=false;const unpublish=await post(x,`/v2/media/${VIDEO}/unpublish`,{team_id:OTHER});
 assert.equal(unpublish.status,200);assert.deepEqual(await unpublish.json(),{updated:true,published:false});
 const removal=x.calls.filter(c=>c.url.endsWith('/sdl_v5_set_media_publication')).at(-1);
 assert.deepEqual(JSON.parse(removal.init.body),{p_id:VIDEO,p_team:OTHER,p_publish:false});
 assert.equal(x.calls.some(c=>c.url.endsWith('/sdl_004_publish_submission')),false);assert.equal(x.writes,0);assert.equal(x.deletes,0);
});
test('all direct v2 routes reject the previous per-video database contract',async()=>{
 const x=await h();x.revision='sdl004-submissions-v1';assert.equal((await x.packaged.fetch(x.request(upload,{method:'POST',body:bytes}),x.env)).status,503);assert.equal(x.writes,0);
});
test('club consent withdrawal never deletes or modifies R2 media',async()=>{
 const x=await h('parent');x.seed();const count=x.objects.size;
 const r=await x.packaged.fetch(x.request(`/v2/club-enrollments/${VIDEO}/consent`,{method:'POST',body:JSON.stringify({accept:false,generation:OTHER}),contentType:'application/json'}),x.env);
 assert.equal(r.status,200);assert.equal(x.objects.size,count);assert.equal(x.deletes,0);assert.equal(x.writes,0);
});

test('media consent and scoped profile and performance coexist on the integrated Worker',async()=>{
 const x=await sharingHarness();
 x.role='parent';
 const fallback=x.rpcOverride;
 let accepted=false;
 const base=()=>({player_id:PLAYER,generation:OTHER,policy_version:currentPolicy,active:accepted,history:[]});
 x.rpcOverride=(rpc,args)=>{
  if(rpc==='sdl_004_submission_contract')return Response.json({
   revision:'sdl004-club-enrollment-v2',rbacVersion:5,mediaRevision:'v5.1-clean-start',
   mediaConsentRevision:currentPolicy,pilotWorkflow:'sdl004-final-pilot-v1'
  });
  if(rpc==='sdl_v5_media_consent_status'){
   assert.deepEqual(args,{p_player:PLAYER});return Response.json(base());
  }
  if(rpc==='sdl_v5_set_media_consent'){
   assert.deepEqual(args,{p_player:PLAYER,p_generation:OTHER,p_accept:!accepted,p_policy:accepted?null:currentPolicy});
   accepted=args.p_accept;
   return Response.json(base());
  }
  if(rpc==='sdl_004_pilot_team_baseball_profile'){
   assert.deepEqual(args,{p_player:PLAYER,p_team:OTHER});
   return Response.json({player_id:PLAYER,team_id:OTHER,jersey:'07',team_approved:true,club_approved:false});
  }
  if(rpc==='sdl_004_pilot_submit_team_performance'){
   assert.equal(args.p_team,OTHER);assert.equal(args.p_player,PLAYER);assert.equal(args.p_key,VIDEO);
   return Response.json({id:VIDEO,status:'pending',revision:1});
  }
  return fallback(rpc,args);
 };
 const read=path=>x.packaged.fetch(x.request(path),x.env);
 const consent='/v2/media/consent?player_id='+PLAYER;
 const profile='/v2/players/'+PLAYER+'/baseball-profile?team_id='+OTHER;
 x.env.SUBMISSIONS_ENABLED='false';
 assert.equal((await read(profile)).status,503);
 assert.equal((await(await read(consent)).json()).active,false);
 assert.equal((await(await post(x,consent,{generation:OTHER,accept:true,policy_version:currentPolicy})).json()).active,true);
 assert.equal((await(await post(x,consent,{generation:OTHER,accept:false,policy_version:null})).json()).active,false);
 x.env.SUBMISSIONS_ENABLED='true';
 const teamProfile=await(await read(profile)).json();
 assert.deepEqual([teamProfile.team_id,teamProfile.jersey,teamProfile.team_approved,teamProfile.club_approved],[OTHER,'07',true,false]);
 const saved=await post(x,'/v2/players/'+PLAYER+'/performance',{
  team_id:OTHER,protocol_id:'exit-radar-v1',value:75,unit:'mph',date:'2026-12-18',evidence:'Synthetic',
  request_key:VIDEO,official:false
 });
 assert.equal(saved.status,200);
 assert.deepEqual(await saved.json(),{id:VIDEO,status:'pending',revision:1});
});

test('integrated Worker retains media eligibility, gallery, review inbox and action summary routes',async()=>{
 const x=await sharingHarness();
 x.env.MEDIA_DOWNLOAD_ENABLED='true';
 x.env.MEDIA_PLAYBACK_ENABLED='true';
 x.rpcOverride=(name,args)=>{
  if(name==='sdl_004_session_active')return Response.json(true);
  if(name==='sdl_004_submission_contract')return Response.json({revision:'sdl004-club-enrollment-v2',rbacVersion:5,mediaRevision:'v5.1-clean-start',
   mediaConsentRevision:currentPolicy,mediaPublicationRevision:'team-publication-v1',mediaDownloadRevision:'team-download-v1',
   mediaInboxRevision:'review-inbox-v1',mediaReviewRevision:'independent-review-v1'});
  if(name==='sdl_v5_media_publication_eligibility'){assert.deepEqual(args,{p_id:VIDEO});return Response.json({eligible:true});}
  if(name==='sdl_v5_shared_media_list'){assert.deepEqual(args,{p_team:OTHER,p_before:null,p_before_id:null});return Response.json({items:[{id:VIDEO}],next_cursor:null});}
  assert.equal(name,'sdl_v5_video_review_inbox');
  assert.equal(args.p_scope_team,OTHER);
  assert.equal(args.p_role,'coach');
  return Response.json({revision:'review-inbox-v1',status:'ready',complete:true,pendingTotal:1,filteredTotal:1,teams:[],players:[],
   items:args.p_count_only?[]:[{id:VIDEO,playerId:PLAYER,teamId:OTHER,teamIds:[OTHER],status:'pending',category:'pitching',can_review:true,
     object_key:'Synthetic internal field'}],nextCursor:null});
 };
 const read=async path=>{const r=await x.packaged.fetch(x.request(path),x.env);assert.equal(r.status,200);return r.json();};
 assert.deepEqual(await read('/v2/media/publication-eligibility?media_id='+VIDEO),{eligible:true});
 assert.deepEqual((await read('/v2/media/clubhouse?team_id='+OTHER)).items,[{id:VIDEO,can_download:true}]);
 const scope='?role=coach&scope_team_id='+OTHER;
 const inbox=await read('/v2/media/review-inbox'+scope);
 assert.equal(inbox.items[0].id,VIDEO);
 assert.doesNotMatch(JSON.stringify(inbox),/object_key|Synthetic internal field/);
 assert.deepEqual((await read('/v2/media/action-summary'+scope)).items,[{kind:'video_review',available:true,count:1,required:false}]);
});
