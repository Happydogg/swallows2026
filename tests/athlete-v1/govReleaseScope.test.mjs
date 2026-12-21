import assert from 'node:assert/strict';
import test from 'node:test';
import {pathToFileURL} from 'node:url';
import {harness, until, user} from '../helpers/appHarness.mjs';

const runtime = process.env.SDL004_VUE_RUNTIME;
const club = '10000000-0000-4000-8000-000000000001';
const teamA = '10000000-0000-4000-8000-000000000002';
const teamB = '10000000-0000-4000-8000-000000000003';
const player = '10000000-0000-4000-8000-000000000004';
const athlete = '10000000-0000-4000-8000-000000000005';
const receipt = '10000000-0000-4000-8000-000000000006';
const row = {id:player,preferred_name:'Synthetic player',jersey:'07',organization_id:club};

for (const [mode,role,chosen] of [
  ['coach','coach',teamB],['manager','manager',teamA],['admin','club_admin',teamB],['family','guardian',teamB]
]) {
  test(`integrated ${mode} workspace passes the exact performance team and role's write intent`, {skip:!runtime}, async t=>{
    const Vue = await import(pathToFileURL(runtime).href);
    const h = await harness(t, null, {athleteV1Enabled:true});
    const actor = user('synthetic-'+mode);
    const contextTeams = (mode === 'manager' ? [teamA] : [teamA,teamB])
      .map(id=>({id,organization_id:club,name:id===teamA?'U10':'U12',roles:[role]}));
    const assignments = mode==='admin' ? [teamA,teamB] : [chosen];
    h.loginUser = actor;
    h.rows.sdl_v5_account_context = {
      version:1,user_id:actor.id,roles:[role],teams:contextTeams,
      organizations:[{id:club,name:'Synthetic club',roles:[role]}],
      direct_memberships:{organizations:[],teams:[],guardian_links:mode==='family'?1:0},
      platform:{view:false,sensitive_write:false}
    };
    h.rows.athlete_guardians = mode==='family' ? [{athlete_id:athlete,status:'verified',relationship:'parent'}] : [];
    h.rows.players = [{...row,athlete_id:athlete}];
    h.rows.roster = [teamA,teamB].map(team_id=>({...row,team_id}));
    h.rows.sdl_v5_authorized_roster = {
      version:1,role,next_after:null,rows:[{
        ...row,team_ids:assignments,scope_actions:{enter_official_statistics:true,correct_official_statistics:true}
      }]
    };
    h.rows.sdl_004_pilot_workspace = {
      protocols:[{id:'exit-radar-v1',label:'Exit velocity',unit:'km/h',metric:'exit_velo'}]
    };
    h.rows.sdl_004_pilot_submit_team_performance = {id:receipt,revision:1,status:mode==='family'?'pending':'approved'};
    await h.app.signInAndLoad();
    assert.equal(h.app.workspaceMode.value,mode);
    await until(()=>h.app.performancePlayers.value.some(x=>x.id===player));
    if (mode==='coach') assert.deepEqual([...h.app.performancePlayers.value[0].team_ids],[teamA,teamB]);
    if (mode==='family') assert.equal(h.app.performancePlayers.value[0].team_ids,undefined);

    const {PerformanceWorkspace} = h.module('components/PerformanceWorkspace.js');
    const scope = Vue.effectScope();
    t.after(()=>scope.stop());
    const view = scope.run(()=>PerformanceWorkspace.setup({
      auth:h.app.loginController, mode, fixedPlayerId:player, athleteV1Enabled:h.app.athleteV1Enabled,
      get players(){ return h.app.performancePlayers.value; },
      get teams(){ return h.app.performanceTeams.value; },
      selectedTeamId:mode==='manager'?chosen:''
    },{emit:()=>{}}));
    await until(()=>view.entryTeamOptions.value.some(x=>x.id===chosen));
    if (['coach','admin'].includes(mode)) {
      assert.equal(view.official.value,false);
      view.entryTeamId.value=chosen;
    }
    await until(()=>view.canSubmit.value);
    assert.equal(view.official.value,mode!=='family');
    assert.equal(view.canCorrect.value,mode!=='family');
    if (mode==='coach'||mode==='family'){
      const reads=h.calls.filter(x=>x.rpc==='sdl_v5_authorized_roster');
      assert.equal(reads.at(-1).args.p_role,role);
      assert.equal(reads.at(-1).args.p_team,mode==='coach'?chosen:null);
    }
    assert.equal(view.selectedTeamId.value,chosen);
    view.form.value={protocolId:'exit-radar-v1',value:'95',date:'2026-12-18',evidence:'Synthetic radar',reason:''};
    await view.save();
    const calls=h.calls.filter(c=>c.rpc==='sdl_004_pilot_submit_team_performance');
    assert.equal(calls.length,1);
    assert.equal(calls[0].args.p_player,player);
    assert.equal(calls[0].args.p_team,chosen);
    assert.equal(calls[0].args.p_official,mode!=='family');
    if (mode==='coach') {
      h.rows.sdl_v5_authorized_roster = {
        version:1,role,next_after:null,rows:[{
          ...row,team_ids:[teamA],scope_actions:{enter_official_statistics:false,correct_official_statistics:false}
        }]
      };
      view.entryTeamId.value=teamA;
      await until(()=>view.ready.value && h.calls.some(x=>x.rpc==='sdl_v5_authorized_roster'&&x.args.p_team===teamA));
      assert.equal(view.official.value,false);
      assert.equal(view.canCorrect.value,false);
      await view.save();
      assert.equal(h.calls.filter(c=>c.rpc==='sdl_004_pilot_submit_team_performance').length,1);
    }
  });
}
