import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';

const reference = process.env.SDL004B_V5_REFERENCE;
assert.ok(reference, 'Set SDL004B_V5_REFERENCE to the local v5 reference checkout.');
const commit = execFileSync('git', ['-C', reference, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
assert.equal(commit, 'fa6d24b6f236575708bda9a9f5e9c63a27d95b4f');
const ref = path => pathToFileURL(resolve(reference, path)).href;
const { rbacV5 } = await import(ref('tests/helpers/rbacV5.mjs'));
const { uuid, player, peer, peerAthlete, teammate, team, otherTeam, org, otherOrg, outsider, parent, coach } =
  await import(ref('tests/helpers/submissionDatabase.mjs'));
const { adminUser, enrollment, peerEnrollment } = await import(ref('tests/helpers/clubWorkflow.mjs'));
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');

async function fixture(t) {
  const c = await rbacV5(t);
  await c.db.exec(`RESET ROLE;
    INSERT INTO public.athletes(id)
      SELECT DISTINCT athlete_id FROM public.players WHERE athlete_id IS NOT NULL ON CONFLICT DO NOTHING;
    WITH seed AS (SELECT id, row_number() OVER(ORDER BY id)+50 AS jersey FROM public.players)
      UPDATE public.players p SET jersey=seed.jersey::text FROM seed WHERE p.id=seed.id;
    CREATE UNIQUE INDEX players_jersey_normalized_key ON public.players ((jersey::integer));
    ALTER TABLE public.players ADD COLUMN IF NOT EXISTS name text;
    ALTER TABLE public.teams ADD UNIQUE(id,organization_id);
  `);
  const discovery = read('../platform-admin/baseline.sql').match(/CREATE OR REPLACE FUNCTION sdl_rbac_v5.discovery_(?:team|org)_roles\(\)[\s\S]+?\$function\$;/g);
  assert.equal(discovery.length, 2);
  await c.db.exec(discovery.join('\n'));
  const rollback = read('../../backend/release/athlete/rollback.sql');
  await c.db.exec(rollback.split('-- BEGIN PREVIOUS DEFINITIONS\n')[1].split('-- END PREVIOUS DEFINITIONS')[0]);
  await c.db.exec(read('../../supabase/migrations/20261220125621_sdl004b_athlete_enrollment_jerseys.sql'));
  await c.db.exec(read('./performance-preimages.sql'));
  await c.db.exec(read('../../supabase/migrations/20261220153837_sdl004b_scope_official_records_to_team.sql'));
  return c;
}

const b = uuid(1200);
const official = (teamId, player, key, staged = true) =>
  `SELECT public.sdl_004_pilot_submit_team_performance('${teamId}','${player}','exit-radar-v1',73,CURRENT_DATE,'Fixture evidence','${uuid(key)}',${staged}) AS r;`;
const legacy = (player, key) =>
  `SELECT public.sdl_004_pilot_submit_performance('${player}','exit-radar-v1',73,CURRENT_DATE,'Fixture evidence','${uuid(key)}',true) AS r;`;
const correction = (prior, key) =>
  `SELECT public.sdl_v5_correct_official('${prior}','exit-radar-v1',79,CURRENT_DATE,'Fixture new evidence','${uuid(key)}','Fixture reason') AS r;`;
const review = id => `SELECT public.sdl_004_pilot_review_performance('${id}','approved','',1);`;
const receive = async (as, user, query) => (await as(user,query))[0].r;

async function addTeamB(c) {
  await c.db.exec(`RESET ROLE;
    INSERT INTO public.teams(id,organization_id,status) VALUES('${b}','${org}','active');
    INSERT INTO public.organization_memberships(organization_id,user_id,role,status)
      VALUES('${org}','${outsider}','staff','active'),('${org}','${parent}','staff','active'),
        ('${otherOrg}','${coach}','admin','active');
    INSERT INTO public.team_memberships(team_id,user_id,role,status)
      VALUES('${b}','${outsider}','coach','active'),('${team}','${parent}','manager','active');
    SELECT set_config('request.jwt.claim.sub','${adminUser}',false);
    SELECT public.sdl_v5_set_team_jersey('${peer}','${b}','17',null,'Fixture team B');
  `);
}

test('performance scope holds for coaches, managers, club admins and accounts with multiple roles', async t => {
  const c=await fixture(t);
  const {as,owner}=c;
  await addTeamB(c);
  await splitApproval(c);
  await assert.rejects(as(coach,legacy(peer,1201)),{code:'PT409'});
  await assert.rejects(as(coach,official(b,peer,1202)),{code:'42501'});
  await assert.rejects(as(parent,official(b,peer,1203)),{code:'42501'});
  const owned=await receive(as,outsider,official(b,peer,1204));
  const replay=await receive(as,outsider,official(b,peer,1204));
  assert.deepEqual(replay,owned);
  const scoped=await receive(as,outsider,`SELECT public.sdl_004_pilot_team_baseball_profile('${peer}','${b}') AS r;`);
  const roster=await receive(as,adminUser,`SELECT public.sdl_v5_authorized_roster('club_admin','${org}','${b}') AS r;`);
  assert.equal(scoped.jersey,roster.rows.find(row=>row.id===peer).jersey);
  assert.equal(scoped.jersey,'17');
  await assert.rejects(as(coach,`SELECT public.sdl_004_pilot_team_baseball_profile('${peer}','${b}');`),{code:'42501'});

  await assert.rejects(as(coach,correction(owned.id,1205)),{code:'42501'});
  await assert.rejects(as(parent,correction(owned.id,1206)),{code:'42501'});
  const [{session_id:session}]=await owner(`SELECT session_id FROM public.sdl_performance_submissions WHERE id='${owned.id}';`);
  await assert.rejects(as(coach,`SELECT public.sdl_004_approve_statistics('${session}',ARRAY[]::text[]);`),{code:'42501'});
  await assert.rejects(as(coach,`SELECT public.sdl_004_pilot_save_growth('${peer}',CURRENT_DATE,151,40,'${session}',0,'Cannot modify another team source');`),{code:'42501'});
  await assert.rejects(as(teammate,`SELECT public.sdl_004_pilot_save_growth('${peer}',CURRENT_DATE,151,40,'${session}',0,'Use a separate growth record');`),{code:'42501'});
  await as(teammate,`SELECT public.sdl_004_pilot_save_growth('${peer}',CURRENT_DATE,151,40);`);
  assert.equal(await receive(as,adminUser,correction(owned.id,1207)).then(r=>r.status),'approved');

  const pending=await receive(as,teammate,official(b,peer,1208,false));
  await assert.rejects(as(coach,review(pending.id)),{code:'42501'});
  await assert.rejects(as(adminUser,review(pending.id)),{code:'42501'});
  const queueA=await receive(as,coach,`SELECT public.sdl_004_pilot_performance(null,'${team}','pending') AS r;`);
  assert.equal(queueA.some(row=>row.id===pending.id),false);
  const queueB=await receive(as,outsider,`SELECT public.sdl_004_pilot_performance(null,'${b}','pending') AS r;`);
  assert.equal(queueB.find(row=>row.id===pending.id).can_review,true);
  await as(outsider,review(pending.id));

  await owner(`UPDATE public.player_team_memberships SET status='inactive',end_date=CURRENT_DATE WHERE player_id='${peer}' AND team_id='${team}';`);
  assert.equal(await receive(as,outsider,correction(pending.id,1209)).then(r=>r.status),'approved');
  const family=await receive(as,teammate,`SELECT public.sdl_004_pilot_performance('${peer}') AS r;`);
  assert.ok(family.some(row=>row.id===pending.id));
});

test('legacy official records remain writable only when their recorded roster history has one team', async t => {
  const c=await fixture(t);
  const {as,owner}=c;
  const fresh=await receive(as,coach,legacy(peer,1240));
  // Simulate a pre-migration row with no immutable team binding.
  await owner(`UPDATE public.sdl_performance_submissions SET team_id=NULL WHERE id='${fresh.id}';`);
  assert.equal(await receive(as,coach,correction(fresh.id,1241)).then(r=>r.status),'approved');
  const second=await receive(as,coach,legacy(peer,1242));
  await owner(`UPDATE public.sdl_performance_submissions SET team_id=NULL WHERE id='${second.id}';`);
  await addTeamB(c);
  for (const actor of [coach,outsider,adminUser]) await assert.rejects(as(actor,correction(second.id,1243)),{code:'42501'});
  const family=await receive(as,teammate,`SELECT public.sdl_004_pilot_performance('${peer}') AS r;`);
  assert.equal(family.find(row=>row.id===second.id).team_id,null);
});

test('additional club preserves official rows and sharing, and subsequent source departure leaves destination authority intact',async t=>{
  const {as,owner,generation}=await fixture(t);
  await owner(`INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES ('${otherOrg}','${outsider}','admin','active');`);
  const source=await receive(as,coach,official(team,peer,1280));
  const g=await generation(peerEnrollment);
  await as(teammate,`SELECT public.sdl_004_club_consent('${peerEnrollment}','${g}',true,'sdl004-clubhouse-v1');`);
  await as(teammate,`SELECT public.sdl_004_set_statistic_consent('${peerEnrollment}','${g}',true,ARRAY['broad_jump','throwing_velo','exit_velo','sprint_time'],'baseball-sessions-v5');`);
  const snapshots=()=>owner(`SELECT
    (SELECT to_jsonb(e) FROM public.sdl_club_enrollments e WHERE id='${peerEnrollment}') AS enrollment,
    (SELECT jsonb_agg(to_jsonb(m) ORDER BY m.id) FROM public.player_team_memberships m WHERE player_id='${peer}') AS roster,
    (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.id) FROM public.sdl_official_statistics s WHERE player_id='${peer}') AS statistics,
    (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.sdl_statistic_consents c WHERE enrollment_id='${peerEnrollment}') AS stats_consent,
    (SELECT jsonb_agg(to_jsonb(c) ORDER BY c.id) FROM public.sdl_club_consents c WHERE enrollment_id='${peerEnrollment}') AS club_consent;`);
  const before=await snapshots();
  for (const key of ['roster','statistics','stats_consent','club_consent']) assert.ok(before[0][key]?.length>0);
  const [{id:request}]=await as(teammate,`SELECT public.sdl_v5_request_additional_club('${peer}','${team}','${otherTeam}','Fixture destination') AS id;`);
  const [{id:destination}]=await as(outsider,`SELECT public.sdl_v5_approve_additional_club('${request}','17','Verified fixture') AS id;`);
  assert.deepEqual(await snapshots(),before);
  assert.deepEqual(await owner(`SELECT athlete_id,organization_id FROM public.players WHERE id='${destination}';`),
    [{athlete_id:peerAthlete,organization_id:otherOrg}]);
  const [{id:destinationEnrollment,recording_storage_authorized:recording}]=await owner(`SELECT id,recording_storage_authorized
    FROM public.sdl_club_enrollments WHERE athlete_id='${peerAthlete}' AND organization_id='${otherOrg}';`);
  assert.equal(recording,false);
  assert.deepEqual(await owner(`SELECT id FROM public.sdl_club_consents WHERE enrollment_id='${destinationEnrollment}'
    UNION ALL SELECT id FROM public.sdl_statistic_consents WHERE enrollment_id='${destinationEnrollment}'
    UNION ALL SELECT id FROM public.sdl_official_statistics WHERE player_id='${destination}';`),[]);
  await assert.rejects(as(outsider,correction(source.id,1281)),{code:'42501'});
  const dest=await receive(as,outsider,official(otherTeam,destination,1282));
  await owner(`UPDATE public.sdl_club_enrollments SET status='ended',ended_at=now() WHERE id='${peerEnrollment}';`);
  assert.equal(await receive(as,outsider,correction(dest.id,1283)).then(r=>r.status),'approved');
  await assert.rejects(as(coach,correction(source.id,1284)),{code:'42501'});
});

test('team write disable keeps record lineage, authorized history and guardian consent withdrawal',async t=>{
  const {as,owner,generation,db}=await fixture(t);
  const record=await receive(as,coach,official(team,peer,1300));
  const g=await generation(peerEnrollment);
  await as(teammate,`SELECT public.sdl_004_club_consent('${peerEnrollment}','${g}',true,'sdl004-clubhouse-v1');`);
  const snapshot=()=>owner(`SELECT team_id,session_id,status FROM public.sdl_performance_submissions WHERE id='${record.id}';`);
  const before=await snapshot();
  await db.exec('RESET ROLE;'+read('../../backend/release/athlete/disable-team-writes.sql'));
  await assert.rejects(as(coach,correction(record.id,1301)),{code:'42501'});
  await assert.rejects(as(coach,official(team,peer,1302)),{code:'42501'});
  await assert.rejects(as(coach,legacy(peer,1303)),{code:'42501'});
  const found=await receive(as,teammate,`SELECT public.sdl_004_pilot_performance('${peer}') AS r;`);
  assert.equal(found.find(row=>row.id===record.id).team_id,team);
  await as(teammate,`SELECT public.sdl_004_club_consent('${peerEnrollment}','${g}',false,null);`);
  assert.deepEqual(await snapshot(),before);
});


test('migrated media workflow preserves review, team publication, downloads and sharing withdrawal',async t=>{
  const c=await fixture(t);
  await splitApproval(c);
  await c.owner(`UPDATE public.sdl_club_enrollments SET recording_storage_authorized=true,
    recording_permission_ref='Fixture permission' WHERE id='${enrollment}';`);
  await c.grant();
  const video=await c.upload(parent,player);
  await c.owner(`UPDATE public.sdl_video_submissions SET subject_scope='single_athlete',
    subject_confirmed_by='${coach}' WHERE id='${video}';`);
  await assert.rejects(c.as(outsider,`SELECT public.sdl_004_review_submission('${video}','approved','Fixture');`),{code:'42501'});
  await c.as(coach,`SELECT public.sdl_004_review_submission('${video}','approved','Fixture');`);
  await assert.rejects(c.publish(video,[otherTeam]),{code:'42501'});
  await c.publish(video);
  assert.equal(await c.canRead(video,teammate),true);
  assert.equal(await receive(c.as,parent,`SELECT public.sdl_v5_authorize_download('${video}') AS r;`),true);
  assert.equal(await receive(c.as,outsider,`SELECT public.sdl_v5_authorize_download('${video}') AS r;`),false);
  await c.withdraw();
  assert.equal(await c.canRead(video,teammate),false);
  assert.equal(await receive(c.as,parent,`SELECT public.sdl_v5_authorize_download('${video}') AS r;`),true);
});

async function splitApproval(c) {
  await c.db.exec('RESET ROLE; ALTER TABLE public.player_team_memberships ADD UNIQUE(id);'+read('./profile-preimages.sql')+read('../../supabase/migrations/20261220164254_sdl004b_split_profile_approval.sql'));
}
const previewClub = (as,actor,p=peer) => receive(as,actor,`SELECT public.sdl_004_pilot_baseball_profile('${p}') AS r;`);
const previewTeam = (as,actor,t,p=peer) =>
  receive(as,actor,`SELECT public.sdl_004_pilot_team_baseball_profile('${p}','${t}') AS r;`);
const sqlJSON = value => value === null ? 'NULL::jsonb' : "'"+JSON.stringify(value).replaceAll("'","''")+"'::jsonb";
const reviewClub = (as,actor,approve,snapshot,p=peer) =>
  as(actor,`SELECT public.sdl_v5_review_club_profile('${p}',${approve},${sqlJSON(snapshot)});`);
const reviewTeam = (as,actor,t,approve,snapshot,p=peer) =>
  as(actor,`SELECT public.sdl_v5_review_team_profile('${p}','${t}',${approve},${sqlJSON(snapshot)});`);
const editTeam = (as,actor,t,jersey,position,expected) =>
  as(actor,`SELECT public.sdl_v5_set_team_profile('${peer}','${t}','${jersey}',${position===null?'NULL':"'"+position+"'"},'${expected.jersey}',${expected.position===null?'NULL':"'"+expected.position+"'"},'Fixture review');`);

test('split approval permits distinct team jerseys and positions with independent club and team invalidation',async t=>{
  const c=await fixture(t);
  const {as,generation}=c;
  await addTeamB(c);
  await splitApproval(c);
  const ambiguous=await previewClub(as,coach);
  assert.equal(ambiguous.team_selection_required,true);
  assert.equal(ambiguous.jersey_requires_team_review,false);
  assert.equal(ambiguous.team_profile,null);
  const first=await previewTeam(as,coach,team);
  const second=await previewTeam(as,outsider,b);
  await editTeam(as,adminUser,team,'07','P',first.team_profile);
  await editTeam(as,adminUser,b,'17','OF',second.team_profile);
  const a=await previewTeam(as,coach,team);
  const z=await previewTeam(as,outsider,b);
  assert.deepEqual([a.jersey,a.position,z.jersey,z.position],['07','P','17','OF']);
  await assert.rejects(reviewClub(as,adminUser,true,a.club_profile),{code:'42501'});
  await assert.rejects(reviewTeam(as,coach,b,true,z.team_profile),{code:'42501'});
  await assert.rejects(reviewTeam(as,parent,team,true,a.team_profile),{code:'42501'});
  await assert.rejects(editTeam(as,coach,b,'18','1B',z.team_profile),{code:'42501'});
  await assert.rejects(reviewTeam(as,coach,team,true,first.team_profile),{code:'PT409'});
  await assert.rejects(editTeam(as,adminUser,team,'08','P',first.team_profile),{code:'PT409'});
  // Legacy multi-team approval reviews club fields without signing off either team.
  await as(coach,`SELECT public.sdl_004_pilot_approve_profile('${peer}',true);`);
  assert.equal((await previewTeam(as,coach,team)).approved,false);
  await reviewTeam(as,coach,team,true,a.team_profile);
  await reviewTeam(as,outsider,b,true,z.team_profile);
  assert.equal((await previewTeam(as,coach,team)).approved,true);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);

  const g=await generation(peerEnrollment);
  await as(teammate,`SELECT public.sdl_004_set_statistic_consent('${peerEnrollment}','${g}',true,ARRAY['broad_jump','throwing_velo','exit_velo','sprint_time'],'baseball-sessions-v5');`);
  await receive(as,coach,official(team,peer,1400));
  const clubhouse=(actor,t)=>as(actor,`SELECT id,jersey,position FROM public.sdl_004_clubhouse_roster('${t}') WHERE id='${peer}';`);
  const leaderboard=(actor,t)=>as(actor,`SELECT player_id,jersey FROM public.sdl_004_clubhouse_leaderboard('${t}') WHERE player_id='${peer}';`);
  assert.deepEqual(await clubhouse(coach,team),[{id:peer,jersey:'07',position:'P'}]);
  assert.deepEqual(await clubhouse(outsider,b),[{id:peer,jersey:'17',position:'OF'}]);
  assert.equal((await leaderboard(coach,team))[0].jersey,'07');
  const sessions=(actor,t)=>as(actor,`SELECT player_id FROM public.sdl_v5_clubhouse_sessions('${t}') WHERE player_id='${peer}';`);
  assert.ok((await sessions(coach,team)).length>0);
  const bBefore=await leaderboard(outsider,b);
  const bSessions=await sessions(outsider,b);
  await editTeam(as,adminUser,team,'08','P',a.team_profile);
  assert.equal((await previewTeam(as,coach,team)).team_approved,false);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);
  assert.deepEqual(await clubhouse(coach,team),[]);
  assert.deepEqual(await leaderboard(coach,team),[]);
  assert.deepEqual(await leaderboard(outsider,b),bBefore);
  assert.deepEqual(await sessions(coach,team),[]);
  assert.deepEqual(await sessions(outsider,b),bSessions);
  await editTeam(as,adminUser,team,'07','P',(await previewTeam(as,coach,team)).team_profile);
  assert.equal((await previewTeam(as,coach,team)).team_approved,false,'Reverting a jersey cannot restore approval');
  await reviewTeam(as,coach,team,true,(await previewTeam(as,coach,team)).team_profile);
  await editTeam(as,adminUser,team,'07','C',(await previewTeam(as,coach,team)).team_profile);
  assert.equal((await previewTeam(as,coach,team)).team_approved,false);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);

  await as(coach,`SELECT public.sdl_v5_edit_profile('${peer}','{"preferred_name":"Revised fixture"}',${sqlJSON({preferred_name:a.preferred_name})},'Club data edit');`);
  const changedClub=await previewTeam(as,outsider,b);
  assert.equal(changedClub.club_approved,false);
  assert.equal(changedClub.team_approved,true);
  await assert.rejects(reviewClub(as,coach,true,a.club_profile),{code:'PT409'});
  await reviewClub(as,coach,true,changedClub.club_profile);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);
  await reviewTeam(as,outsider,b,false,null);
  const revoked=await previewTeam(as,outsider,b);
  assert.equal(revoked.club_approved,true);
  assert.equal(revoked.team_approved,false);
});

test('split migration preserves authentic single- and multi-team reviews and leaves new transfers unapproved',async t=>{
  const c=await fixture(t);
  const {as,owner}=c;
  await addTeamB(c);
  const [{jersey:seed}]=await owner(`SELECT jersey FROM public.players WHERE id='${peer}';`);
  await as(adminUser,`SELECT public.sdl_v5_set_team_jersey('${peer}','${b}','${seed}','17','Legacy same jersey');`);
  await owner(`UPDATE public.players SET position='IF' WHERE id IN ('${peer}','${player}');`);
  for(const p of [peer,player]) await as(coach,`SELECT public.sdl_004_pilot_approve_profile('${p}',true);`);
  const [{n:events}]=await owner('SELECT count(*)::int AS n FROM public.sdl_pilot_events;');
  await splitApproval(c);
  assert.equal((await owner('SELECT count(*)::int AS n FROM public.sdl_pilot_events;'))[0].n,events);
  assert.deepEqual(await owner(`SELECT count(*)::int AS n FROM sdl_rbac_v5.team_profile_reviews WHERE approved AND legacy_event_order IS NOT NULL;`),[{n:3}]);
  const single=await previewTeam(as,coach,team,player);
  assert.equal(single.approved,true);
  await as(adminUser,`SELECT public.sdl_v5_set_team_profile('${player}','${team}','${single.jersey}','C',
    '${single.jersey}','IF','Team position override');`);
  await as(coach,`SELECT public.sdl_v5_edit_profile('${player}','{"position":"IF"}','{"position":"C"}','Legacy team position reset');`);
  const legacyEdit=await previewTeam(as,coach,team,player);
  assert.deepEqual([legacyEdit.position,legacyEdit.club_approved,legacyEdit.team_approved],['IF',true,false]);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);
  const original=await previewTeam(as,coach,team);
  await editTeam(as,adminUser,team,original.jersey,'P',original.team_profile);
  const source=await previewTeam(as,coach,team);
  await reviewTeam(as,coach,team,true,source.team_profile);
  const destination=uuid(1450);
  await owner(`INSERT INTO public.teams(id,organization_id,status) VALUES('${destination}','${org}','active');`);
  const [{r:request}]=await as(adminUser,`SELECT public.sdl_v5_request_transfer('${peer}','${team}','${destination}','Fixture team transfer') AS r;`);
  await as(adminUser,`SELECT public.sdl_v5_approve_transfer('${request}','destination',null,'Fixture team transfer');`);
  const moved=await previewTeam(as,adminUser,destination);
  assert.deepEqual([moved.jersey,moved.position,moved.club_approved,moved.team_approved],[source.jersey,source.position,true,false]);
  assert.equal((await previewTeam(as,outsider,b)).approved,true);
  const after=await previewClub(as,outsider);
  assert.equal(after.club_approved,true);
  assert.equal(after.approved,false);
});

test('profile write disable preserves existing review state and assignment data',async t=>{
  const c=await fixture(t);
  const {as,db}=c;
  await splitApproval(c);
  await as(coach,`SELECT public.sdl_004_pilot_approve_profile('${peer}',true);`);
  const before=await previewTeam(as,coach,team);
  assert.equal(before.approved,true);
  await db.exec('RESET ROLE;'+read('../../backend/release/athlete/disable-profile-writes.sql'));
  await assert.rejects(reviewClub(as,coach,false,null),{code:'42501'});
  await assert.rejects(reviewTeam(as,coach,team,false,null),{code:'42501'});
  await assert.rejects(as(coach,`SELECT public.sdl_004_pilot_approve_profile('${peer}',false);`),{code:'42501'});
  await assert.rejects(editTeam(as,adminUser,team,'88','P',before.team_profile),{code:'42501'});
  assert.deepEqual(await previewTeam(as,coach,team),before);
});


test('split migration leaves verified enrollment, athlete identity and duplicate constraints intact',async t=>{
  const c=await fixture(t);
  const {as,owner}=c;
  await splitApproval(c);
  await owner(`INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES
    ('${otherOrg}','${outsider}','admin','active');`);
  const request=`SELECT public.sdl_v5_request_additional_club('${peer}','${team}','${otherTeam}','Fixture intake') AS r;`;
  const key=await receive(as,teammate,request);
  await assert.rejects(as(teammate,request),{code:'PT409'});
  const approval=`SELECT public.sdl_v5_approve_additional_club('${key}','37','Fixture additional club') AS r;`;
  await assert.rejects(as(teammate,approval),{code:'42501'});
  const destination=await receive(as,outsider,approval);
  await assert.rejects(as(outsider,approval),{code:'PT409'});
  const rows=await owner(`SELECT id,athlete_id FROM public.players WHERE id IN ('${peer}','${destination}') ORDER BY id;`);
  assert.equal(rows.length,2);
  assert.ok(rows.every(row=>row.athlete_id===peerAthlete));
  assert.deepEqual(await owner(`SELECT count(*)::int AS n FROM public.sdl_club_enrollments
    WHERE athlete_id='${peerAthlete}' AND status='active' AND ended_at IS NULL;`),[{n:2}]);
  await assert.rejects(owner(`INSERT INTO public.players(athlete_id,organization_id,preferred_name,jersey)
    VALUES('${peerAthlete}','${otherOrg}','Duplicate fixture','38');`),{code:'23505'});
  assert.equal((await previewTeam(as,outsider,otherTeam,destination)).approved,false);
});
