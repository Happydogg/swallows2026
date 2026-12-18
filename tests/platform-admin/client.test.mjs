import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createPlatformAdministrationService} from '../../js/platformAdministrationService.js';
import {createClubAdminEmailHandler,createInviteEmailHandler} from '../../supabase/functions/_shared/invitation-email.mjs';

const origin='https://sdl-ux-live.pages.dev';
const appUrl='https://sdl004-staff.sdl-ux-preview.pages.dev/';
const receipt={schema_version:1,id:crypto.randomUUID(),revision:1,token:'e'.repeat(64),
 email:'qa@example.invalid',expires_at:'2026-12-22T10:00:00Z'};
const input={organizationId:crypto.randomUUID(),requestId:crypto.randomUUID(),email:receipt.email,reason:'QA'};
function harness({write=true,provider=200,db=200}={}){
 const calls=[];
 let generation=1;
 const options={supabaseUrl:'https://wvurolqbjhuckkkjiiiv.supabase.co',appUrl,
   publishableKey:'publishable',mailApiKey:'provider',from:'QA',allowedOrigins:[origin],
   fetchImpl:async (url,params)=>{
     calls.push([String(url),JSON.parse(params.body),params.headers]);
     return String(url).includes('/rpc/')?Response.json(receipt,{status:db}):Response.json({},{status:provider});
   }};
 const client={rpc:async(name,args)=>{calls.push([name,args]);return {data:receipt}},
   functions:{invoke:async(name,{body})=>{
     assert.equal(name,'club-admin-invitation-email');
     const response=await createClubAdminEmailHandler(options)(request(body));
     return response.ok?{data:await response.json()}:{error:{context:{status:response.status}}};
   }}};
 const service=createPlatformAdministrationService({client,
   captureScope:()=>({generation,platform:{view:true,sensitive_write:write}}),
   isCurrentScope:s=>s.generation===generation});
 return {service,calls,options,change:()=>{generation++}};
}
const request=body=>new Request('https://example.invalid',{method:'POST',headers:{origin,authorization:'Bearer fixture'},body:JSON.stringify(body)});

test('scoped PA-03 calls, exact lookup requires step-up, no untrusted RPC names',async()=>{
 const {service,calls}=harness({write:false});
 await service.overview();await service.clubs({query:'A'});await service.club(input);
 await service.roles({userId:receipt.id});await service.activity({before:'9007199254740993'});
 await service.accounts();await service.invitations(input);
 await assert.rejects(service.accounts(input),{status:403});
 await assert.rejects(service.invite({...input,mode:'email'}),{status:403});
 assert.equal(calls.length,7);assert.equal(calls[4][1].p_before,'9007199254740993');
 assert.deepEqual(calls[1],['sdl_pa_clubs',{p_query:'A',p_cursor:null,p_limit:25}]);
});
test('direct assignment, private links, revoke and stale-scope rejection',async()=>{
 const {service,calls,change}=harness();
 await service.createClub({...input,name:'New club'});
 await service.setAdmin({...input,userId:receipt.id,grant:true});
 const r=await service.invite({...input,mode:'private'});
 assert.equal(r.privateLink,appUrl+'#club-admin-invite='+receipt.token);assert.ok(!('token' in r));
 await service.revoke({...receipt,reason:'QA'});
 const late=service.replace({...receipt,mode:'private',reason:'QA'});change();
 await assert.rejects(late,{name:'AbortError'});
 assert.deepEqual(calls.map(([n])=>n),['sdl_pa_create_club','sdl_pa_set_admin','sdl_pa_invite_issue','sdl_pa_invite_revoke','sdl_pa_invite_rotate']);
 assert.equal(calls[0][1].p_request,input.requestId);
});
test('email issue and replacement forward caller authority once, with no token in client receipt',async()=>{
 const {service,calls}=harness();
 const mail=await service.invite({...input,mode:'email'});
 assert.equal(mail.delivery_status,'accepted');assert.ok(!('token' in mail));
 await service.replace({id:receipt.id,revision:1,mode:'email',reason:'QA'});
 assert.equal(calls.length,4);
 assert.ok(calls[0][0].endsWith('/sdl_pa_invite_issue'));
 assert.equal(calls[0][2].Authorization,'Bearer fixture');
 assert.deepEqual(calls[0][1],{p_org:input.organizationId,p_email:input.email,p_request:input.requestId,p_reason:'QA'});
 assert.ok(calls[1][1].text.includes(appUrl+'#club-admin-invite='+receipt.token));
 assert.equal(calls[1][2]['Idempotency-Key'],'sdl-club-admin-invite/'+receipt.id+'/1');
 assert.ok(calls[2][0].endsWith('/sdl_pa_invite_rotate'));assert.equal(calls[2][1].p_id,receipt.id);
});
test('provider failure returns pending receipt, denied writes never send',async()=>{
 const denied=harness({db:403});
 await assert.rejects(denied.service.invite({...input,mode:'email'}),{status:403});
 assert.equal(denied.calls.length,1);
 const {service}=harness({provider:500});
 const r=await service.invite({...input,mode:'email'});assert.equal(r.id,receipt.id);assert.equal(r.delivery_status,'failed');
});
test('staff endpoint ignores attempts to switch authority or choose a different RPC',async()=>{
 const {options,calls}=harness();
 await createInviteEmailHandler(options)(request({action:'issue',platform:true,role:'club_admin',rpc:'sdl_pa_invite_issue'}));
 assert.ok(calls[0][0].endsWith('/sdl_v5_staff_invite_issue'));
 assert.ok(calls[1][1].text.includes('#staff-invite='));
});
