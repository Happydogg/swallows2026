import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createInviteEmailHandler} from '../../supabase/functions/staff-invitation-email/invitation-email.mjs';

const origin='https://sdl-ux-live.pages.dev', appUrl='https://sdl004-staff.sdl-ux-preview.pages.dev/';
const receipt={id:crypto.randomUUID(),revision:1,email:'coach@example.invalid',token:'1'.repeat(64),expires_at:'2030-01-01T12:00:00Z'};
async function exercise({action='issue',originHeader=origin,jwt=true,db=200,mail=200}={}) {
 const calls=[];
 const handler=createInviteEmailHandler({supabaseUrl:'https://wvurolqbjhuckkkjiiiv.supabase.co',
  appUrl,publishableKey:'public',mailApiKey:'provider',from:'test',allowedOrigins:[origin],
  fetchImpl:async (url,params)=>{
   calls.push({url:String(url),headers:params.headers,data:JSON.parse(params.body)});
   return calls.length===1?Response.json(receipt,{status:db}):Response.json({},{status:mail});
  }});
 const request=new Request('https://example.invalid',{method:'POST',headers:{Origin:originHeader,...jwt?{Authorization:'Bearer synthetic'}:{}},
 body:JSON.stringify({action,invitation_id:receipt.id,revision:1,email:'ignored@example.invalid',organization_id:'club',reason:'Test',
 assignments:[{team_id:'team',role:'coach'}],request_id:'req'})});
 const res=await handler(request);
 return {calls,status:res.status,result:await res.json()};
}
for(const action of ['issue','resend']) test('Scoped staff email '+action,async()=>{
 const {calls,result,status}=await exercise({action});
 assert.equal(status,200); assert.equal(calls.length,2);
 assert.ok(calls[0].url.endsWith('sdl_v5_staff_invite_'+(action==='issue'?'issue':'rotate')));
 assert.equal(calls[0].headers.Authorization,'Bearer synthetic');
 assert.equal(calls[1].headers.Authorization,'Bearer provider');
 assert.equal(calls[1].headers['Idempotency-Key'],'sdl-staff-invite/'+receipt.id+'/1');
 assert.deepEqual(calls[1].data.to,[receipt.email]);
 assert.ok(calls[1].data.text.includes(appUrl+'#staff-invite='+receipt.token));
 assert.equal(result.delivery_status,'accepted');
 assert.equal(result.token,undefined);
});
test('reject invalid origin, missing bearer and unknown action before fetch',async()=>{
 for(const params of [{originHeader:'https://attacker.invalid'},{jwt:false},{action:'other'}]) assert.equal((await exercise(params)).calls.length,0);
});
test('denied issuance and stale revisions never send',async()=>{
 for(const db of [401,403,409,410,429]){const r=await exercise({db});assert.equal(r.status,db);assert.equal(r.calls.length,1);}
});
test('provider failure preserves a retryable receipt without leaking token',async()=>{
 const {result}=await exercise({mail:500});
 assert.equal(result.id,receipt.id);assert.equal(result.delivery_status,'failed');assert.equal(result.token,undefined);
});
