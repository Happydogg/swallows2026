import test from 'node:test';
import assert from 'node:assert/strict';
import {fetchGuardianTeamLabels} from '../js/guardianTeamLabels.js';
const context={roles:['guardian','coach'],teams:[
 {id:'a',organization_id:'org',name:'QA Team A1',roles:['guardian']},
 {id:'b',organization_id:'org',name:'QA Team A2',roles:['guardian']},
 {id:'c',organization_id:'other',name:'Other club',roles:['guardian']},
 {id:'d',organization_id:'org',name:'Staff roster',roles:['coach']}
]};
const ok=rows=>({data:{version:1,role:'guardian',rows,next_after:null},error:null});
test('only exact linked player/team mappings in the guardian organization are displayed',async()=>{
 const calls=[];
 const client={rpc:async(name,args)=>{calls.push([name,args]);return ok([
  {id:'p1',organization_id:'org',team_ids:['a','b','c','d','missing','a']},
  {id:'p2',organization_id:'org',team_ids:['b']},
  {id:'p3',organization_id:'org',team_ids:['a']}
 ]);}};
 const result=await fetchGuardianTeamLabels(client,context,['p1','p2']);
 assert.deepEqual([...result],[['p1','QA Team A1, QA Team A2'],['p2','QA Team A2']]);
 assert.deepEqual(calls,[['sdl_v5_authorized_roster',{p_role:'guardian',p_organization:null,p_team:null,p_after:null,p_limit:200}]]);
});
test('no linked players or authorized guardian teams means no request',async()=>{
 const client={rpc:()=>{throw Error('must not request');}};
 assert.equal((await fetchGuardianTeamLabels(client,context,[])).size,0);
 assert.equal((await fetchGuardianTeamLabels(client,{roles:['guardian'],teams:[context.teams[3]]},['p1'])).size,0);
});
test('paginates and only adds the linked child from a later page',async()=>{
 const rows=Array.from({length:200},(_,i)=>({id:'a'+String(i).padStart(3,'0'),organization_id:'org',team_ids:['a']}));
 let calls=0;
 const client={rpc:async(_,args)=>++calls===1?
  {data:{version:1,role:'guardian',rows,next_after:'a199'}}:
  (assert.equal(args.p_after,'a199'),ok([{id:'p1',organization_id:'org',team_ids:['b']}]))};
 assert.deepEqual([...await fetchGuardianTeamLabels(client,context,['p1'])],[['p1','QA Team A2']]);
 assert.equal(calls,2);
});
test('malformed or denied roster response fails closed for labels',async()=>{
 for(const reply of [{error:{message:'denied'}},{data:{version:1,role:'coach',rows:[],next_after:null}}]){
  await assert.rejects(fetchGuardianTeamLabels({rpc:async()=>reply},context,['p1']),/Invalid guardian roster/);
 }
});
