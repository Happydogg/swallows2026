import assert from 'node:assert/strict';
import test from 'node:test';
import { pilotWorkflowRoute, PILOT_REVISION } from '../../backend/worker/pilotWorkflowRoutes.mjs';

test('managed roster registration presents the team jersey conflict as a 409', async () => {
  globalThis.window = { supabase: { createClient: () => ({}) } };
  let createManagedRosterAdminService;
  try {
    ({ createManagedRosterAdminService } = await import('../../js/managedRosterAdminService.js'));
  } finally {
    delete globalThis.window;
  }
  const organizationId = crypto.randomUUID();
  const teamId = crypto.randomUUID();
  const context = {
    roles: ['club_admin'],
    organizations: [{ id: organizationId, roles: ['club_admin'] }],
    teams: [{ id: teamId, organization_id: organizationId, roles: ['club_admin'] }]
  };
  const auth = { accountContext: { value: context }, captureIdentity: () => ({}), isCurrentIdentity: () => true };
  const client = { rpc: async (name, args) => {
    assert.equal(name, 'sdl_v5_register_player');
    assert.equal(args.p_team, teamId);
    assert.equal(args.p_jersey, '07');
    return { status: 409, error: { code: '23505' } };
  } };
  const service = createManagedRosterAdminService({ auth, client });
  await assert.rejects(service.registerPlayer({
    role: 'club_admin', organizationId, teamId, name: 'Fixture', jersey: '07',
    reason: 'Fixture', requestKey: crypto.randomUUID()
  }), { status: 409, message: 'Choose a different jersey for the selected team, then retry.' });
});

test('Clubhouse profile route forwards the reviewed jersey and the ambiguity flag', async () => {
  const player = crypto.randomUUID();
  const url = new URL(`https://local.invalid/v2/players/${player}/baseball-profile`);
  for (const jersey of ['07', null]) {
    const response = await pilotWorkflowRoute({
      request: new Request(url), url, path: url.pathname,
      contract: { pilotWorkflow: PILOT_REVISION },
      validId: id => id === player,
      json: (body, status) => Response.json(body, { status }),
      call: async (rpc, args) => {
        assert.equal(rpc, 'sdl_004_pilot_baseball_profile');
        assert.deepEqual(args, { p_player: player });
        return { value: { jersey, jersey_requires_team_review: jersey === null, private_field: 'fixture' } };
      }
    });
    assert.equal(response.status, 200);
    const data = await response.json();
    assert.equal(data.jersey, jersey);
    assert.equal(data.jersey_requires_team_review, jersey === null);
    assert.equal(data.private_field, undefined);
  }
});

test('explicit team preview and measurement preserve the chosen team through the Worker', async () => {
  const p = crypto.randomUUID();
  const t = crypto.randomUUID();
  const key = crypto.randomUUID();
  const call = async (path, init, check) => {
    const url = new URL('https://local.invalid' + path);
    return pilotWorkflowRoute({
      request: new Request(url, init), url, path: url.pathname,
      contract: { pilotWorkflow: PILOT_REVISION },
      validId: id => /^[0-9a-f-]{36}$/.test(id),
      json: (body, status) => Response.json(body, { status }),
      call: check
    });
  };
  const preview = await call(`/v2/players/${p}/baseball-profile?team_id=${t}`, {}, async (rpc,args) => {
    assert.equal(rpc,'sdl_004_pilot_team_baseball_profile');
    assert.deepEqual(args,{p_player:p,p_team:t});
    return {value:{team_id:t,jersey:'07',jersey_requires_team_review:false,club_approved:true,team_approved:false,
      team_selection_required:false,team_profile:{assignment_id:key,jersey:'07',position:'P'}}};
  });
  const profile=await preview.json();
  assert.equal(profile.team_id,t);
  assert.equal(profile.club_approved,true);
  assert.equal(profile.team_approved,false);
  assert.deepEqual(profile.team_profile,{assignment_id:key,jersey:'07',position:'P'});
  const save = await call(`/v2/players/${p}/performance`, {
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({team_id:t,protocol_id:'exit-radar-v1',value:70,unit:'mph',date:'2026-01-01',evidence:'Fixture',official:true,request_key:key})
  }, async (rpc,args) => {
    assert.equal(rpc,'sdl_004_pilot_submit_team_performance');
    assert.equal(args.p_team,t);
    assert.equal(args.p_key,key);
    return {value:{id:key,status:'approved',revision:1}};
  });
  assert.equal(save.status,200);
});
