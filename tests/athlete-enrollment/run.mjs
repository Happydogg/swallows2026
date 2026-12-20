import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { once } from 'node:events';
import test from 'node:test';

const container = process.env.SDL004B_TEST_CONTAINER;
assert.ok(container, 'Set SDL004B_TEST_CONTAINER to a disposable PostgreSQL 17 container.');
const network = execFileSync('docker', ['inspect', '--format', '{{.HostConfig.NetworkMode}}', container], { encoding: 'utf8' }).trim();
assert.equal(network, 'none', 'The fixture container must be network-isolated.');
const database = 'athlete_fixture_' + randomUUID().replaceAll('-', '');
execFileSync('docker', ['exec', container, 'createdb', '-h', '/var/run/postgresql', '-U', 'postgres', database]);
const psql = ['exec', '-i', container, 'psql', '-X', '-qAt', '-v', 'ON_ERROR_STOP=1', '-h', '/var/run/postgresql', '-U', 'postgres', '-d', database];
const setup = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const execute = (query) => {
  try {
    return execFileSync('docker', psql, { input: '\\set VERBOSITY verbose\n' + query, encoding: 'utf8', stdio: ['pipe', 'pipe', 'pipe'] }).trim();
  } catch (error) {
    throw new Error(error.stderr);
  }
};
const policy = (user) => `SET request.jwt.claims = '{"sub":"${user}","session_id":"${user}","aal":"aal2"}'; SET ROLE authenticated;`;
const as = (user, sql) => execute(policy(user) + sql);
const fail = (user, sql, code) => assert.throws(() => as(user, sql), new RegExp(code));
const uuid = n => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const [guardian, adminA, adminB, managerB, outsider] = [1, 2, 3, 4, 5].map(uuid);
const [clubA, clubB, clubC, teamA, teamA2, teamB, teamC] = [10, 11, 12, 20, 21, 22, 23].map(uuid);
const [athlete, athlete2, player, player2, sourceEnrollment] = [30, 31, 40, 41, 50].map(uuid);
const request = (p = player, team = teamB, source = teamA) =>
  `SELECT public.sdl_v5_request_additional_club('${p}','${source}','${team}','Synthetic shared label');`;
const approve = (id, jersey = '07') =>
  `SELECT public.sdl_v5_approve_additional_club('${id}','${jersey}','Fixture intake');`;
const roster = (club, team) =>
  `SELECT public.sdl_v5_authorized_roster('club_admin','${club}','${team}');`;
const setJersey = (p, team, jersey, prior = null) =>
  `SELECT public.sdl_v5_set_team_jersey('${p}','${team}','${jersey}',${prior === null ? 'NULL' : "'"+prior+"'"},'Fixture change');`;
const register = (team, jersey, key) =>
  `SELECT public.sdl_v5_register_player('${team}','Fixture registration','${jersey}','${uuid(key)}','Fixture intake');`;
const preview = p => `SELECT public.sdl_004_pilot_baseball_profile('${p}');`;
const approveProfile = p => `SELECT public.sdl_004_pilot_approve_profile('${p}',true);`;
const editJersey = (p, next, expected) => `SELECT public.sdl_v5_edit_profile('${p}','{"jersey":"${next}"}','{"jersey":"${expected}"}','Fixture legacy edit');`;
const rollback = setup('../../backend/release/athlete/rollback.sql');
const preimages = rollback.split('-- BEGIN PREVIOUS DEFINITIONS\n')[1].split('-- END PREVIOUS DEFINITIONS')[0];
const migration = setup('../../supabase/migrations/20261220125621_sdl004b_athlete_enrollment_jerseys.sql');

const baseline = setup('../platform-admin/baseline.sql').replace(/CREATE ROLE (anon|authenticated|service_role|supabase_auth_admin);/g,
  statement => 'DO $role$ BEGIN ' + statement + ' EXCEPTION WHEN duplicate_object THEN NULL; END $role$;');
execute(baseline + setup('./fixture.sql') + preimages);
execute(`
INSERT INTO auth.users(id,email) SELECT id,id||'@example.invalid' FROM unnest(ARRAY[${[guardian, adminA, adminB, managerB, outsider].map(id => "'"+id+"'::uuid")}]) x(id);
INSERT INTO auth.sessions(id,user_id) SELECT id,id FROM auth.users;
INSERT INTO public.profiles(id) SELECT id FROM auth.users;
INSERT INTO public.organizations(id,name,slug) VALUES ('${clubA}','Fixture A','a'),('${clubB}','Fixture B','b'),('${clubC}','Fixture C','c');
INSERT INTO public.teams(id,organization_id,name) VALUES ('${teamA}','${clubA}','A1'),('${teamA2}','${clubA}','A2'),('${teamB}','${clubB}','B1'),('${teamC}','${clubC}','C1');
INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES
 ('${clubA}','${adminA}','admin','active'),('${clubB}','${adminB}','admin','active'),('${clubB}','${managerB}','staff','active'),('${clubC}','${adminB}','admin','active');
INSERT INTO public.team_memberships(team_id,user_id,role,status) VALUES ('${teamB}','${managerB}','manager','active'),('${teamA}','${adminA}','coach','active'),('${teamA2}','${adminA}','coach','active');
INSERT INTO public.athletes(id) VALUES ('${athlete}'),('${athlete2}');
INSERT INTO public.athlete_guardians VALUES ('${athlete}','${guardian}','verified'),('${athlete2}','${guardian}','verified');
INSERT INTO public.players(id,organization_id,athlete_id,preferred_name,jersey,private_note) VALUES
 ('${player}','${clubA}','${athlete}','Source profile','07','Source-only note'),
 ('${player2}','${clubA}','${athlete2}','Other profile','09','Other source note'),
 ('${uuid(42)}',NULL,NULL,'Legacy record','92',NULL);
INSERT INTO public.sdl_club_enrollments(id,athlete_id,organization_id,recording_storage_authorized) VALUES
 ('${sourceEnrollment}','${athlete}','${clubA}',true),('${uuid(51)}','${athlete2}','${clubA}',false);
INSERT INTO public.player_team_memberships(player_id,organization_id,team_id,status,start_date) VALUES
 ('${player}','${clubA}','${teamA}','active',CURRENT_DATE),('${player2}','${clubA}','${teamA}','active',CURRENT_DATE);
`);

// Run rollback before divergent jerseys exist, using a synthetic copy so forward tests keep the migrated database.
const rollbackDb = database + '_rollback';
execFileSync('docker', ['exec', container, 'createdb', '-h', '/var/run/postgresql', '-U', 'postgres', '-T', database, rollbackDb]);
const rollbackPsql = [...psql.slice(0, -1), rollbackDb];
const runRollback = sql => execFileSync('docker', rollbackPsql, { input: sql, encoding: 'utf8', stdio: ['pipe','pipe','pipe'] }).trim();
assert.throws(() => runRollback(`BEGIN;
  INSERT INTO public.players(organization_id,athlete_id,preferred_name,jersey)
  VALUES ('${clubA}','${athlete}','Legacy duplicate fixture','98');
  ${migration.replace(/^BEGIN;/,'')}`),
  error => error.stderr.includes('Duplicate athlete/club records require owner reconciliation'));
runRollback(migration + rollback);
assert.equal(runRollback(`SELECT to_regclass('public.players_jersey_normalized_key') IS NOT NULL
 AND NOT has_function_privilege('authenticated','public.sdl_v5_request_additional_club(uuid,uuid,uuid,text)','EXECUTE')
 AND (SELECT count(*) FROM public.players)=3;`), 't');

execute(migration);

test('migration preserves legacy identities and rejects unsafe changes', () => {
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE athlete_id IS NULL AND organization_id IS NULL;`), '1');
  assert.throws(() => execute(`UPDATE public.players SET athlete_id='${athlete2}' WHERE id='${player}';`), /PT409/);
  assert.throws(() => execute(`INSERT INTO public.players(organization_id,athlete_id,preferred_name,jersey)
    VALUES ('${clubA}','${athlete}','Duplicate','92');`), /23505/);
  assert.equal(execute(`SELECT jersey FROM public.player_team_memberships WHERE player_id='${player}' AND team_id='${teamA}';`), '07');
});

test('team jersey normalization, scoped reads, registration and historic jersey preservation', () => {
  as(adminA, setJersey(player, teamA2, '12'));
  fail(adminA, register(teamA,'7',100), '23505');
  assert.throws(() => execute(`UPDATE public.players SET jersey='30' WHERE id='${player}';`), /Choose a team/);
  const registered = as(adminA, register(teamA2,'7',100));
  assert.equal(as(adminA, register(teamA2,'7',100)),registered);
  fail(adminA, setJersey(player, teamA2,'07','12'), 'PT409');
  fail(adminA, setJersey(player, teamA2,'13','99'), 'PT409');
  fail(managerB, setJersey(player,teamB,'13'), '42501');
  assert.equal(JSON.parse(as(adminA, roster(clubA,teamA))).rows.find(x => x.id === player).jersey, '07');
  assert.equal(JSON.parse(as(adminA, roster(clubA,teamA2))).rows.find(x => x.id === player).jersey, '12');
  as(adminA,`SELECT public.sdl_v5_set_roster('${registered}','${teamA2}',false,'End fixture slot');`);
  assert.equal(execute(`SELECT jersey FROM public.player_team_memberships WHERE player_id='${registered}' AND end_date IS NOT NULL;`), '7');
  assert.notEqual(as(adminA, register(teamA2,'07',101)),registered);
  assert.throws(() => execute(rollback), /cannot be represented by the legacy model/);
});

test('profile approval and legacy edits use the effective jersey for a sole team', () => {
  as(adminA, setJersey(player2, teamA, '17', '09'));
  assert.equal(JSON.parse(as(adminA, preview(player2))).jersey, '17');
  as(adminA, approveProfile(player2));
  assert.equal(execute(`SELECT details->'profile'->>'jersey' FROM public.sdl_pilot_events WHERE target='${player2}' AND action='baseball_profile_approved';`), '17');
  as(adminA, editJersey(player2, '17', '17'));
  assert.equal(execute(`SELECT jersey FROM public.players WHERE id='${player2}';`), '09');
  assert.equal(JSON.parse(as(adminA, preview(player2))).approved, true);
  fail(adminA, editJersey(player2, '09', '09'), 'PT409');
  as(adminA, editJersey(player2, '09', '17'));
  assert.equal(execute(`SELECT jersey FROM public.player_team_memberships WHERE player_id='${player2}' AND end_date IS NULL;`), '09');
  assert.equal(JSON.parse(as(adminA, preview(player2))).approved, false);
  const ambiguous = JSON.parse(as(adminA, preview(player)));
  assert.equal(ambiguous.jersey, null);
  assert.equal(ambiguous.jersey_requires_team_review, true);
  fail(adminA, approveProfile(player), 'PT409');
});

test('guardian and target admin authorize a new club without sharing source records or consent', () => {
  fail(outsider,request(),'42501');
  fail(guardian,request(athlete),'42501');
  fail(guardian,request(player,teamB,teamC),'42501');
  const initialGeneration = execute(`SELECT generation FROM public.sdl_club_enrollments WHERE id='${sourceEnrollment}';`);
  as(adminB,register(teamB,'88',102));
  const id = as(guardian,request());
  fail(guardian,request(),'PT409');
  fail(adminB,approve(uuid(999)),'42501');
  fail(adminA,approve(id),'42501');
  fail(managerB,approve(id),'42501');
  fail(guardian,approve(id),'42501');
  fail(adminB,`SELECT athlete FROM sdl_rbac_v5.additional_club_requests;`,'42501');
  const review = JSON.parse(as(adminB,`SELECT public.sdl_v5_review_additional_club('${id}');`));
  assert.deepEqual(Object.keys(review).sort(),['expires_at','preferred_name','team_id']);
  assert.equal(review.preferred_name,'Synthetic shared label');
  fail(adminB,approve(id,'88'),'PT409');
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE athlete_id='${athlete}' AND organization_id='${clubB}';`),'0');
  const destination = as(adminB,approve(id));
  assert.notEqual(destination,player);
  assert.equal(execute(`SELECT athlete_id FROM public.players WHERE id='${destination}';`),athlete);
  assert.equal(execute(`SELECT generation FROM public.sdl_club_enrollments WHERE id='${sourceEnrollment}' AND status='active' AND recording_storage_authorized;`),initialGeneration);
  assert.equal(execute(`SELECT count(*) FROM public.sdl_club_enrollments WHERE athlete_id='${athlete}' AND status='active';`),'2');
  assert.equal(execute(`SELECT count(*) FROM public.sdl_club_enrollments WHERE athlete_id='${athlete}' AND organization_id='${clubB}' AND NOT recording_storage_authorized;`),'1');
  assert.equal(execute(`SELECT count(*) FROM public.player_team_memberships WHERE player_id='${player}' AND end_date IS NULL;`),'2');
  assert.equal(as(adminB,`SELECT private_note FROM public.players WHERE id='${player}';`),'');
  assert.equal(execute(`SELECT private_note IS NULL FROM public.players WHERE id='${destination}';`),'t');
  assert.equal(execute(`SELECT count(*) FROM public.team_memberships WHERE user_id='${guardian}' AND team_id='${teamB}' AND role='parent';`),'1');
  fail(adminB,roster(clubA,teamA),'42501');
  fail(adminB,approve(id),'PT409');
  const conflicts = as(guardian,request());
  fail(adminB,approve(conflicts),'PT409');
  as(guardian,`SELECT public.sdl_v5_revoke_additional_club('${conflicts}');`);
});

test('expired, revoked, restricted and self-approved requests cannot link an athlete', () => {
  let id = as(guardian,request(player,teamC));
  execute(`UPDATE sdl_rbac_v5.additional_club_requests SET expires_at=now()-interval '1 second' WHERE id='${id}';`);
  fail(adminB,approve(id),'PT409');
  id = as(guardian,request(player,teamC));
  fail(outsider,`SELECT public.sdl_v5_revoke_additional_club('${id}');`,'42501');
  as(guardian,`SELECT public.sdl_v5_revoke_additional_club('${id}');`);
  fail(adminB,approve(id),'PT409');
  id = as(guardian,request(player,teamC));
  execute(`INSERT INTO sdl_rbac_v5.local_restrictions VALUES ('${guardian}','${clubA}','${teamA}');`);
  fail(adminB,approve(id),'PT409');
  execute(`DELETE FROM sdl_rbac_v5.local_restrictions WHERE guardian='${guardian}';
    INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES ('${clubC}','${guardian}','admin','active');`);
  fail(guardian,approve(id),'42501');
  execute(`UPDATE public.athlete_guardians SET status='revoked' WHERE athlete_id='${athlete}' AND user_id='${guardian}';
    UPDATE public.athlete_guardians SET status='verified' WHERE athlete_id='${athlete}' AND user_id='${guardian}';`);
  fail(adminB,approve(id),'PT409');
});

test('concurrent request and approval in separate PostgreSQL sessions serialize safely', async () => {
  async function race(user, sql) {
    const child = spawn('docker', psql, { stdio: ['pipe','pipe','pipe'] });
    child.stderr.resume();
    const closed = once(child, 'close');
    const output = once(child.stdout, 'data');
    child.stdin.end(`BEGIN;${policy(user)}${sql} SELECT pg_sleep(2); COMMIT;`);
    await Promise.race([output,closed]);
    assert.equal(execute("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event='PgSleep';"),'1');
    fail(user,sql,'PT409');
    assert.equal((await closed)[0],0);
  }
  await race(guardian,request(player2));
  const id = execute(`SELECT id FROM sdl_rbac_v5.additional_club_requests WHERE athlete='${athlete2}' AND status='pending';`);
  await race(adminB,approve(id,'09'));
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE athlete_id='${athlete2}' AND organization_id='${clubB}';`),'1');
});

test('existing same-club and cross-club transfers retain their original semantics', () => {
  const movable = as(adminA,register(teamA,'23',103));
  as(adminA,setJersey(movable,teamA,'24','23'));
  as(adminA,approveProfile(movable));
  assert.equal(JSON.parse(as(adminA,preview(movable))).approved,true);
  const transfer = (from,to) => as(adminA,`SELECT public.sdl_v5_request_transfer('${movable}','${from}','${to}','Fixture move');`);
  assert.equal(as(adminA,`SELECT public.sdl_v5_approve_transfer('${transfer(teamA,teamA2)}','destination',NULL,'Internal move');`),'t');
  assert.equal(execute(`SELECT jersey FROM public.player_team_memberships WHERE player_id='${movable}' AND team_id='${teamA2}' AND end_date IS NULL;`),'24');
  assert.equal(JSON.parse(as(adminA,preview(movable))).approved,true);
  as(adminA,setJersey(movable,teamA,'27'));
  assert.equal(JSON.parse(as(adminA,preview(movable))).approved,false);
  const id = transfer(teamA2,teamC);
  const identity = execute(`SELECT athlete_id FROM public.players WHERE id='${movable}';`);
  execute(`INSERT INTO public.athlete_guardians VALUES ('${identity}','${guardian}','verified');`);
  assert.equal(as(guardian,`SELECT public.sdl_v5_approve_transfer('${id}','guardian',NULL,'Authorize move');`),'f');
  assert.equal(as(adminB,`SELECT public.sdl_v5_approve_transfer('${id}','destination','23','External move');`),'t');
  assert.equal(execute(`SELECT count(*) FROM public.sdl_club_enrollments WHERE athlete_id='${identity}' AND organization_id='${clubA}' AND status='ended';`),'1');
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE athlete_id='${identity}' AND organization_id='${clubC}';`),'1');
});

test('registration replay across concurrent sessions retains one permanent athlete and player', async () => {
  const sql = register(teamA,'64',1260);
  const before = Number(execute('SELECT count(*) FROM public.athletes;'));
  const child = spawn('docker', psql, { stdio: ['pipe','pipe','pipe'] });
  child.stderr.resume();
  const closed = once(child, 'close');
  const output = once(child.stdout, 'data');
  child.stdin.end(`BEGIN;${policy(adminA)}${sql} SELECT pg_sleep(2); COMMIT;`);
  const [first] = await output;
  assert.equal(execute("SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND wait_event='PgSleep';"),'1');
  const second = as(adminA,sql);
  assert.equal((await closed)[0],0);
  assert.equal(first.toString().trim(),second);
  assert.equal(Number(execute('SELECT count(*) FROM public.athletes;')),before+1);
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE id='${second}';`),'1');
});

test('ending one assignment removes only its own media publication; editing a jersey removes neither', () => {
  const playerId = as(adminA,register(teamA,'65',1261));
  as(adminA,setJersey(playerId,teamA2,'66'));
  execute(`INSERT INTO sdl_rbac_v5.media_team_publications(media_id,assignment_id,team_id)
    SELECT '${uuid(1262)}',id,team_id FROM public.player_team_memberships WHERE player_id='${playerId}';`);
  as(adminA,setJersey(playerId,teamA2,'67','66'));
  assert.equal(execute(`SELECT count(*) FROM sdl_rbac_v5.media_team_publications WHERE media_id='${uuid(1262)}' AND revoked_at IS NULL;`),'2');
  as(adminA,`SELECT public.sdl_v5_set_roster('${playerId}','${teamA}',false,'Fixture team end');`);
  assert.equal(execute(`SELECT team_id FROM sdl_rbac_v5.media_team_publications WHERE media_id='${uuid(1262)}' AND revoked_at IS NULL;`),teamA2);
});

test('disable preserves completed enrollments, jersey history and index enforcement', () => {
  const id = as(guardian,request(player2,teamC));
  const before = execute("SELECT count(*) FROM public.sdl_club_enrollments;");
  execute(setup('../../backend/release/athlete/disable.sql'));
  fail(adminB,approve(id),'42501');
  assert.equal(execute(`SELECT status || ':' || (preferred_name IS NULL)::text FROM sdl_rbac_v5.additional_club_requests WHERE id='${id}';`),'revoked:true');
  assert.equal(execute("SELECT count(*) FROM sdl_rbac_v5.additional_club_requests WHERE status='approved';"),'2');
  assert.equal(execute("SELECT count(*) FROM public.sdl_club_enrollments;"),before);
  assert.equal(execute("SELECT to_regclass('public.ptm_team_jersey_normalized_key') IS NOT NULL;"),'t');
  assert.equal(JSON.parse(as(adminA,roster(clubA,teamA2))).rows.find(row => row.id===player).jersey,'12');
});

test('legacy grouping keeps identity and team history, with a fallback inside the existing club', () => {
  const repair = setup('../../backend/release/athlete/staging/20261220131013_sdl004b_legacy_player_roster.sql');
  const existingPlayer = execute(`
    SELECT p.id FROM public.players p JOIN public.sdl_club_enrollments e
      ON e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id AND e.status='active'
    WHERE NOT EXISTS (SELECT FROM public.player_team_memberships m
      WHERE m.player_id=p.id AND m.status='active' AND m.end_date IS NULL);
  `);
  const previous = execute(`SELECT e.id || ':' || e.generation FROM public.sdl_club_enrollments e
    JOIN public.players p ON p.athlete_id=e.athlete_id AND e.organization_id=p.organization_id WHERE p.id='${existingPlayer}';`);
  execute(`
    INSERT INTO public.athletes(id) VALUES ('${uuid(60)}'),('${uuid(61)}'),('${uuid(62)}');
    INSERT INTO public.players(id,athlete_id,preferred_name,jersey) VALUES
      ('${uuid(43)}','${uuid(61)}','Legacy fixture two','93'),('${uuid(44)}','${uuid(62)}','Legacy fixture three','94');
  `);
  assert.throws(() => execute(repair), /cohort differs/);
  assert.equal(execute("SELECT count(*) FROM public.organizations WHERE slug='legacy-players-club';"),'0');
  execute(`UPDATE public.players SET athlete_id='${uuid(60)}' WHERE id='${uuid(42)}';`);
  execute(repair);
  assert.equal(execute(`
    SELECT count(*) FROM public.players p
    JOIN public.organizations o ON o.id=p.organization_id AND o.slug='legacy-players-club'
    JOIN public.sdl_club_enrollments e ON e.athlete_id=p.athlete_id AND e.organization_id=o.id
    JOIN public.player_team_memberships m ON m.player_id=p.id AND m.organization_id=o.id
    JOIN public.teams t ON t.id=m.team_id AND t.slug='legacy-players'
    WHERE m.status='active' AND m.end_date IS NULL AND m.jersey=p.jersey AND NOT e.recording_storage_authorized;
  `),'3');
  assert.equal(execute(`SELECT athlete_id FROM public.players WHERE id='${uuid(42)}';`),uuid(60));
  assert.equal(execute(`SELECT e.id || ':' || e.generation FROM public.sdl_club_enrollments e
    JOIN public.players p ON p.athlete_id=e.athlete_id AND e.organization_id=p.organization_id WHERE p.id='${existingPlayer}';`),previous);
  assert.equal(execute(`SELECT count(*) FROM public.player_team_memberships m JOIN public.teams t ON t.id=m.team_id
    WHERE m.player_id='${existingPlayer}' AND m.organization_id='${clubA}'
      AND ((t.slug='legacy-roster' AND m.end_date IS NULL) OR (m.team_id='${teamA2}' AND m.end_date IS NOT NULL));`),'2');
  assert.equal(execute(`SELECT count(*) FROM public.players WHERE organization_id IS NULL;`),'0');
  assert.equal(execute("SELECT count(*) FROM sdl_rbac_v5.events WHERE action='legacy_player_assigned';"),'4');
  assert.equal(execute(`SELECT count(*) FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
    WHERE t.slug IN ('legacy-players','legacy-roster');`),'0');
});
