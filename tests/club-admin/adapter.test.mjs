import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createClubAdministrationService} from '../../js/clubAdministrationService.js';
function harness(){
 let current=1;
 const calls=[];
 const call=async (name,args)=>{calls.push({name,args});return {data:{token:'d'.repeat(64)}};};
 const service=createClubAdministrationService({client:{rpc:call,functions:{invoke:call}},captureScope:()=>current,isCurrentScope:x=>x===current});
 return {service,calls,change:()=>{current++;}};
}
test('preserves request keys and scoped team selection',async()=>{
 const {service,calls}=harness();
 await service.createTeam({organizationId:'org',name:'U12',reason:'QA',requestId:'req'});
 await service.list({organizationId:'org',teamId:'one'});
 assert.deepEqual(calls[0],{name:'sdl_v5_create_team',args:{p_org:'org',p_name:'U12',p_reason:'QA',p_request:'req'}});
 assert.equal(calls[1].args.p_team,'one');
});
test('private link and email each issue exactly once and rotation uses the correct revision',async()=>{
 const {service,calls}=harness();
 const r=await service.invite({mode:'private'});
 assert.equal(r.token,undefined);
 assert.ok(r.privateLink.endsWith('#staff-invite='+'d'.repeat(64)));
 await service.invite({mode:'email'});
 await service.replace({mode:'email',id:'id',revision:2});
 await service.replace({mode:'private',id:'id',revision:3});
 await service.revoke({id:'id',revision:4});
 assert.equal(calls.length,5);assert.equal(calls[1].args.body.action,'issue');
 assert.equal(calls[2].args.body.revision,2);assert.equal(calls[3].args.p_revision,3);assert.equal(calls[4].args.p_revision,4);
});
test('late links are discarded after account change',async()=>{
 const {service,change}=harness();
 const pending=service.invite({mode:'private'});change();await assert.rejects(pending,{name:'AbortError'});
});
