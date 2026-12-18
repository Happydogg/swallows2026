// Focused candidate tests; no network, no real identities.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createGuardianOnboardingService,createGuardianRegistrationService,createPilotAuthMethods} from '../js/guardianOnboardingService.js';
import {createInviteEmailHandler} from '../backend/proposals/sdl004-auth-01/invitation-email.mjs';
const A='11111111-1111-4111-8111-111111111111',B='22222222-2222-4222-8222-222222222222',C='33333333-3333-4333-8333-333333333333',T='a'.repeat(64);
const form={email:' TEST@example.test ',name:'QA Parent',relationship:'parent',mobile:'+85212345678'};
const fixture=()=>{
 let epoch=1,calls=[],reply={data:{ok:true},error:null};
 const client={rpc:(name,args)=>{calls.push({name,args});return Promise.resolve(reply);}};
 const service=createGuardianOnboardingService({client,captureSession:()=>epoch,isCurrentSession:e=>e===epoch});
 return {service,calls,change:()=>epoch++,reply:r=>reply=r};
};
test('one invitation for distinct players, canonical recipient and mobile',async()=>{
 const f=fixture();await f.service.issue(A,[B,C],form);assert.deepEqual(f.calls[0],{name:'sdl_auth_onboarding_issue',args:{p_team:A,p_players:[B,C],p_email:'test@example.test',p_name:'QA Parent',p_relationship:'parent',p_mobile:'+85212345678'}});
 assert.throws(()=>f.service.issue(A,[B,B],form));assert.throws(()=>f.service.issue(A,[B],{...form,mobile:'1234'}));assert.equal(f.calls.length,1);
});
test('confirmation uses exact preview and explicit privacy and guardian acknowledgments',async()=>{
 const f=fixture(),preview={preview_id:A,notice:{version:'test',digest:T}},account={privacy:true,guardian:true,name:'QA Parent',language:'en',mobile:null};
 assert.throws(()=>f.service.confirm(T,preview,[B],{...account,privacy:false}));assert.throws(()=>f.service.preview('bad'));
 await f.service.confirm(T,preview,[B],account);assert.equal(f.calls[0].args.p_notice_digest,T);assert.equal(f.calls[0].args.p_guardian,true);assert.equal(f.calls[0].args.p_mobile,null);
});
test('incorrect-recipient denial is generic; stale response does not leak',async()=>{
 const f=fixture();f.reply({error:{code:'42501',message:'private data must not be echoed'}});await assert.rejects(f.service.preview(T),e=>e.status===403&&!e.message.includes('private data'));
 f.reply({data:{players:[{id:B}]},error:null});const p=f.service.preview(T);f.change();await assert.rejects(p,e=>e.name==='AbortError');
});
test('OTP ordinary login cannot create user; invitation can request signup under hook',async()=>{
 const calls=[];const client={auth:{signInWithOtp:x=>{calls.push(x);return Promise.resolve({data:{},error:null});}}};
 const auth=createPilotAuthMethods({client,redirectTo:'https://example.test/',approvedRedirects:['https://example.test/']});await auth.emailCode('test@example.test');await auth.emailCode('test@example.test',true);assert.deepEqual(calls.map(x=>x.options.shouldCreateUser),[false,true]);
 assert.throws(()=>createPilotAuthMethods({client,redirectTo:'https://evil.test/',approvedRedirects:['https://example.test/']}));
});
test('native password/link operation requires verified expected account ID',async()=>{
 const calls=[];const client={auth:{getUser:async()=>({data:{user:{id:A,email:'test@example.test',email_confirmed_at:'2026-01-01'}},error:null}),updateUser:async x=>{calls.push(x);return{data:{},error:null};},linkIdentity:async x=>{calls.push(x);return{data:{},error:null};}}};
 const auth=createPilotAuthMethods({client,redirectTo:'https://example.test/',approvedRedirects:['https://example.test/']});await assert.rejects(auth.setPassword(B,'long-test-password'));await assert.rejects(auth.linkGoogle(B));await auth.setPassword(A,'long-test-password');await auth.linkGoogle(A);assert.equal(calls.length,2);assert.equal(calls[1].provider,'google');
});
const emailConfig={supabaseUrl:'https://db.example.test/',publishableKey:'public-test',mailApiKey:'mail-test',from:'Sideline Diary <invite@example.test>',appUrl:'https://app.example.test/',allowedOrigins:['https://app.example.test']};
const request=(body,auth='Bearer signed-test',origin='https://app.example.test')=>new Request('https://service.example.test/',{method:'POST',headers:{Authorization:auth,Origin:origin},body:JSON.stringify(body)});
test('email handler calls only scoped RPC and sends only server-returned recipient',async()=>{
 const calls=[];const handler=createInviteEmailHandler({...emailConfig,fetchImpl:async (url,options)=>{calls.push({url:String(url),options});return calls.length===1?Response.json({id:A,token:T,email:'verified-target@example.test',revision:1,expires_at:'2026-01-01'}):Response.json({id:'mail'});}});
 const r=await handler(request({action:'resend',invitation_id:A,revision:1,email:'attacker@example.test'}));const body=await r.json();assert.equal(body.delivery_status,'accepted');assert.equal(calls[0].url,'https://db.example.test/rest/v1/rpc/sdl_auth_onboarding_rotate');assert.equal(calls[0].options.headers.Authorization,'Bearer signed-test');assert.deepEqual(JSON.parse(calls[1].options.body).to,['verified-target@example.test']);assert.equal(r.headers.get('Cache-Control'),'private, no-store');
});
test('failed authorization never sends mail; failed delivery preserves copyable invitation',async()=>{
 let calls=0;let handler=createInviteEmailHandler({...emailConfig,fetchImpl:async()=>{calls++;return new Response(null,{status:403});}});assert.equal((await handler(request({action:'issue'}))).status,403);assert.equal(calls,1);
 assert.equal((await handler(request({action:'issue'},'','https://evil.test'))).status,403);assert.equal(calls,1);
 handler=createInviteEmailHandler({...emailConfig,fetchImpl:async url=>String(url).includes('/rpc/')?Response.json({id:A,token:T,email:'test@example.test',revision:1,expires_at:'2026-01-01'}):new Response(null,{status:429})});
 const r=await handler(request({action:'issue'}));const b=await r.json();assert.equal(b.delivery_status,'failed');assert.equal(b.token,T);
});

test('v2 public acceptance and verified confirmation require explicit decisions and no legacy fallback',async()=>{
 const calls=[];let identity=null;const client={rpc:(name,args)=>{calls.push({name,args});return Promise.resolve({data:{ok:true},error:null});}};
 const service=createGuardianRegistrationService({client,captureSession:()=>identity,isCurrentSession:x=>x===identity});
 const notice={version:'qa-only',digest:T},receipt='b'.repeat(64),preview={preview_id:A};
 await service.legalNotice();
 assert.throws(()=>service.acceptRegistration(T,notice,false));
 await service.acceptRegistration(T,notice,true);
 await assert.rejects(service.preview(T,receipt),e=>e.name==='AbortError');
 identity=1;await service.preview(T,receipt);
 assert.throws(()=>service.confirm(T,receipt,preview,[B],{guardian:true,name:'QA',language:'en'}));
 await service.confirm(T,receipt,preview,[B],{guardian:true,video:false,name:'QA',language:'en'});
 await service.confirm(T,receipt,preview,[B],{guardian:true,video:true,name:'QA',language:'en'});
 assert.deepEqual(calls.map(x=>x.name),['sdl_auth_legal_notice','sdl_auth_registration_accept','sdl_auth_onboarding_preview_v2','sdl_auth_onboarding_confirm_v2','sdl_auth_onboarding_confirm_v2']);
 assert.equal(calls[3].args.p_video,false);assert.equal(calls[4].args.p_video,true);
 assert.equal(calls[4].args.p_acceptance,receipt);
});
test('v2 discards a response after identity changes',async()=>{
 let identity=1;const client={rpc:()=>Promise.resolve({data:{players:[B]},error:null})};
 const service=createGuardianRegistrationService({client,captureSession:()=>identity,isCurrentSession:x=>x===identity});
 const p=service.preview(T,'b'.repeat(64));identity=2;await assert.rejects(p,e=>e.name==='AbortError');
});
