// Optional real Workers runtime simulation, with all outbound traffic disabled.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {createRequire} from 'node:module';
const require=createRequire(new URL('../backend/worker/package.json',import.meta.url));
let Miniflare,convert;try{({Miniflare,convertV4MiniflareOptions:convert}=require('miniflare'));}catch{}
const script=new URL('../backend/worker/.cloudflare/output/v1/workers/default/bundle/index.js',import.meta.url);
test('built Worker starts in workerd, keeps new features disabled and makes no outbound requests',{skip:!Miniflare||!fs.existsSync(script)},async t=>{
 let outbound=0;
 const mf=new Miniflare(convert({modules:true,scriptPath:script.pathname,compatibilityDate:'2026-11-16',
   bindings:{SUPABASE_URL:'https://wvurolqbjhuckkkjiiiv.supabase.co',SUBMISSIONS_ENABLED:'false'},r2Buckets:['MEDIA_BUCKET'],
   outboundService:()=>{outbound++;throw new Error('Outbound access forbidden');}}));
 t.after(()=>mf.dispose());
 const health=await mf.dispatchFetch('https://local.invalid/health');assert.equal(health.status,200);
 const disabled=await mf.dispatchFetch('https://local.invalid/v2/capabilities');assert.equal(disabled.status,503);
 const options=await mf.dispatchFetch('https://local.invalid/v2/submissions',{method:'OPTIONS',headers:{Origin:'http://localhost:5500'}});
 assert.equal(options.status,204);assert.match(options.headers.get('Access-Control-Allow-Headers'),/Idempotency-Key/);
 assert.equal(outbound,0);
});
test('built final-pilot Worker generates invitations in workerd without privileged JWT fallback or external services',{skip:!Miniflare||!fs.existsSync(script)},async t=>{
 const {Response:RuntimeResponse}=require('miniflare'),id='11111111-1111-4111-8111-111111111111';let storedHash='';
 const mf=new Miniflare(convert({modules:true,scriptPath:script.pathname,compatibilityDate:'2026-11-16',bindings:{SUPABASE_URL:'https://wvurolqbjhuckkkjiiiv.supabase.co',SUBMISSIONS_ENABLED:'true',SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',SUPABASE_SECRET_KEY:'sb_secret_synthetic'},r2Buckets:['MEDIA_BUCKET'],outboundService:async request=>{
  const url=new URL(request.url);assert.equal(url.origin,'https://wvurolqbjhuckkkjiiiv.supabase.co');assert.equal(request.headers.get('Authorization'),'Bearer synthetic');
  if(url.pathname==='/auth/v1/user')return RuntimeResponse.json({id});
  const rpc=url.pathname.split('/').pop();if(rpc==='sdl_004_session_active')return RuntimeResponse.json(true);if(rpc==='sdl_004_submission_contract')return RuntimeResponse.json({revision:'sdl004-club-enrollment-v2',pilotWorkflow:'sdl004-final-pilot-v1'});
  assert.equal(rpc,'sdl_004_pilot_issue_invitation');storedHash=(await request.json()).p_hash;return RuntimeResponse.json({id,expires_at:'2026-11-20T00:00:00Z'});
 }}));t.after(()=>mf.dispose());
 const r=await mf.dispatchFetch('https://local.invalid/v2/onboarding/invitations',{method:'POST',headers:{Authorization:'Bearer synthetic','Content-Type':'application/json',Origin:'http://localhost:5500'},body:JSON.stringify({player_id:id,email:'synthetic@example.test'})});assert.equal(r.status,200);const d=await r.json();assert.match(d.token,/^[a-f0-9]{64}$/);assert.match(storedHash,/^[a-f0-9]{64}$/);assert.notEqual(d.token,storedHash);assert.match(r.headers.get('Cache-Control'),/no-store/);
});

test('built Worker streams private and shared ranges and reauthorizes shared downloads with workerd R2',{skip:!Miniflare||!fs.existsSync(script)},async t=>{
 const {Response:RuntimeResponse}=require('miniflare');
 const id='11111111-1111-4111-8111-111111111111';
 const player='22222222-2222-4222-8222-222222222222';
 const team='33333333-3333-4333-8333-333333333333';
 const key='pilot/'+player+'/'+id+'.mp4';
 const bytes=Uint8Array.from({length:24},(_,i)=>i);
 let metadataReads=0, downloads=0, consent=true, allowAudit=true, validKey=true;
 const mf=new Miniflare(convert({modules:true,scriptPath:script.pathname,compatibilityDate:'2026-11-16',
   bindings:{SUPABASE_URL:'https://wvurolqbjhuckkkjiiiv.supabase.co',SUBMISSIONS_ENABLED:'false',
     MEDIA_PLAYBACK_ENABLED:'true',MEDIA_CONSENT_ENABLED:'true',MEDIA_PUBLICATION_ENABLED:'true',MEDIA_DOWNLOAD_ENABLED:'true',
     SUPABASE_PUBLISHABLE_KEY:'sb_publishable_synthetic',SUPABASE_SECRET_KEY:'sb_secret_synthetic'},
   r2Buckets:['MEDIA_BUCKET'],outboundService:async request=>{
     const url=new URL(request.url);
     assert.equal(url.origin,'https://wvurolqbjhuckkkjiiiv.supabase.co');
     if(url.pathname==='/rest/v1/sdl_media_objects'){
       metadataReads++;
       assert.equal(request.headers.get('apikey'),'sb_secret_synthetic');
       assert.equal(request.headers.get('Authorization'),null);
       assert.equal(url.searchParams.get('id'),'eq.'+id);
       return RuntimeResponse.json([{object_key:validKey?key:'legacy/unbound.mp4',player_id:player,byte_size:bytes.length,content_type:'video/mp4'}]);
     }
     assert.equal(request.headers.get('Authorization'),'Bearer synthetic');
     assert.equal(request.headers.get('apikey'),'sb_publishable_synthetic');
     if(url.pathname==='/auth/v1/user')return RuntimeResponse.json({id});
     const rpc=url.pathname.split('/').pop();
     if(rpc==='sdl_004_session_active')return RuntimeResponse.json(true);
     if(rpc==='sdl_004_submission_contract')return RuntimeResponse.json({revision:'sdl004-club-enrollment-v2',rbacVersion:5,
       mediaRevision:'v5.1-clean-start',mediaConsentRevision:'sdl004-clubhouse-view-download-v2',
       mediaPublicationRevision:'team-publication-v1',mediaDownloadRevision:'team-download-v1'});
     if(rpc==='sdl_v5_authorize_shared_playback'||rpc==='sdl_v5_authorize_shared_download'){
       const args=await request.json();
       assert.equal(args.p_id,id);
       if(rpc==='sdl_v5_authorize_shared_download'){downloads++;return RuntimeResponse.json(allowAudit&&consent&&args.p_team===team);}
       return RuntimeResponse.json(consent&&args.p_team===team);
     }
     assert.equal(rpc,'sdl_v5_authorize_playback');
     assert.deepEqual(await request.json(),{p_id:id});
     return RuntimeResponse.json(true);
   }}));
 t.after(()=>mf.dispose());
 const bucket=await mf.getR2Bucket('MEDIA_BUCKET');await bucket.put(key,bytes);
 const path='https://local.invalid/v2/submissions/'+id+'/playback';
 for(const [range,status,contentRange,expected] of [
   [null,200,null,bytes],
   ['bytes=0-23',206,'bytes 0-23/24',bytes],
   ['bytes=2-7',206,'bytes 2-7/24',bytes.slice(2,8)],
   ['bytes=20-',206,'bytes 20-23/24',bytes.slice(20)],
   ['bytes=22-100',206,'bytes 22-23/24',bytes.slice(22)],
   ['bytes=24-',416,'bytes */24',null]
 ]){
   const headers={Authorization:'Bearer synthetic',Origin:'http://localhost:5500'};
   if(range!==null)headers.Range=range;
   const r=await mf.dispatchFetch(path,{headers});
   assert.equal(r.status,status,range??'full GET');
   assert.equal(r.headers.get('Content-Range'),contentRange);
   if(expected){
     assert.equal(r.headers.get('Content-Length'),String(expected.length));
     assert.equal(r.headers.get('Cache-Control'),'private, no-store');
     assert.deepEqual(new Uint8Array(await r.arrayBuffer()),expected);
   }
 }
 const common={Authorization:'Bearer synthetic',Origin:'http://localhost:5500'};
 const shared=(action,scope=team,headers=common)=>mf.dispatchFetch(
   'https://local.invalid/v2/media/'+id+'/'+action+'?team_id='+scope,{headers});
 const playback=await shared('shared-playback',team,{...common,Range:'bytes=5-11'});
 assert.equal(playback.status,206);
 assert.equal(playback.headers.get('Content-Range'),'bytes 5-11/24');
 assert.deepEqual(new Uint8Array(await playback.arrayBuffer()),bytes.slice(5,12));
 const attachment=await shared('shared-download');
 assert.equal(attachment.status,200);
 assert.match(attachment.headers.get('Content-Disposition'),/^attachment/);
 assert.equal(attachment.headers.get('Cache-Control'),'private, no-store');
 assert.deepEqual(new Uint8Array(await attachment.arrayBuffer()),bytes);
 assert.equal(downloads,1);
 allowAudit=false;
 assert.equal((await shared('shared-download')).status,403);
 assert.equal(downloads,2);
 assert.equal((await shared('shared-download',team,{...common,Range:'bytes=0-7'})).status,400);
 assert.equal((await mf.dispatchFetch('https://local.invalid/v2/submissions/'+id+'/download',{headers:common})).status,503);
 const priorMetadata=metadataReads;
 assert.equal((await shared('shared-playback',player)).status,403);
 consent=false;
 assert.equal((await shared('shared-download')).status,403);
 assert.equal(metadataReads,priorMetadata);
 validKey=false;
 const rejected=await mf.dispatchFetch(path,{headers:common});
 assert.equal(rejected.status,503);
 assert.doesNotMatch(await rejected.text(),/legacy\/unbound/);
 assert.equal(downloads,2);
});
