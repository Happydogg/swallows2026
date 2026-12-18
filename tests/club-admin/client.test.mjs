import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
const ref=value=>({value}),computed=get=>({get value(){return get()}});
const source=['managedStaffService','useManagedStaff'].map(f=>readFileSync((f==='useManagedStaff'?'composables/':'js/')+f+'.js','utf8').replace(/^import .*$/gm,'').replace(/^export /gm,'')).join('\n')
const {createManagedStaffService,useManagedStaff}=runInNewContext(source+'\n;({createManagedStaffService,useManagedStaff})',{Vue:{ref,computed,watch(){}},AbortController,DOMException});
const [o,t,u,m]=Array.from({length:4},()=>randomUUID());
function create(role='club_admin',errorCode=null){
 const roles=[role], team={id:t,organization_id:o,name:'Team',roles}, member={id:m,name:'QA',assignments:[{team_id:t,role:'coach',state:'unassigned',allowed_action:'grant'}]};
 const auth={authUser:ref({id:u}),accountContext:ref({roles,organizations:[{id:o,roles}],teams:[team]}),captureIdentity:()=>u,isCurrentIdentity:x=>x===u,authError:ref(null)};
 const calls=[];let reload=0;
 const client={rpc:async (name,args)=>{calls.push([name,JSON.parse(JSON.stringify(args))]);return name==='sdl_v5_staff_directory'?{data:{schema_version:1,organization_id:o,teams:[team],members:[member],next_cursor:null,scope:'staff_roles_only'}}:errorCode?{error:{code:errorCode}}:{data:null}}};
 const service=createManagedStaffService({auth,client});
 const ctrl=useManagedStaff({auth,managedRoster:{teams:ref([team]),role:ref(role),organizationId:ref(o),teamId:ref(t),denied:ref(false)},service,onTeamUpdated:async()=>{reload++}});
 const common={role,organizationId:o,teamId:t,reason:' QA '};
 return {team,member,ctrl,calls,service,common,reload:()=>reload};
}
for(const role of ['manager','club_admin']) test(role+' settings without directory',async()=>{
 const {ctrl,calls,reload,team}=create(role);
 assert.ok(ctrl.openTeamSettings(team));Object.assign(ctrl.teamSettings.value,{name:' Team 1 ',reason:' QA '});assert.ok(await ctrl.saveTeamSettings());
 assert.deepEqual(calls,[['sdl_v5_team_settings',{p_team:t,p_name:'Team 1',p_archive:false,p_reason:'QA',p_case:null}]]);assert.equal(reload(),1)
});
for(const code of [null,'PT409','42501']) test('staff grant '+(code||'success'),async()=>{
 const {ctrl,team,member,calls}=create('club_admin',code);
 assert.ok(await ctrl.loadDirectory());assert.ok(ctrl.prepareStaffChange({team,member,targetRole:'coach',grant:true}));ctrl.pendingChange.value.reason=' QA ';
 assert.equal(await ctrl.commitStaffChange(),!code);assert.deepEqual(calls[0],['sdl_v5_staff_directory',{p_org:o,p_team:t,p_limit:25,p_cursor:null}]);assert.deepEqual(calls[1],['sdl_v5_set_staff',{p_scope:t,p_target:m,p_role:'coach',p_grant:true,p_reason:'QA'}]);
 assert.equal(ctrl.pendingChange.value,null);assert.equal(calls.length,code?2:3);
 if(code==='42501')assert.equal(ctrl.members.value.length,0);
 if(!code)assert.equal(calls[2][0],'sdl_v5_staff_directory');
});
test('manager denies promotion, self, other team, archive, invalid reason',async()=>{
 const {common,service,calls}=create('manager');
 for(let override of [{targetRole:'manager'},{targetRole:'club_admin'},{targetUserId:u},{teamId:randomUUID()},{reason:' '},{reason:'x'.repeat(501)}])await assert.rejects(service.setStaffRole({...common,targetRole:'coach',targetUserId:m,grant:true,...override}));
 await assert.rejects(service.updateTeamSettings({...common,name:'Team',archive:true}));assert.equal(calls.length,0);
});
