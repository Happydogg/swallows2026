import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';

const read = async path => (await readFile(new URL(path, import.meta.url), 'utf8')).replaceAll('\r\n', '\n');
const id = () => crypto.randomUUID();

test('Calendar RPCs use live SDL v5 membership and publish lease-bound snapshots', async t => {
  const db = new PGlite({ extensions: { pgcrypto } });
  t.after(() => db.close());
  const sql = async (query, ...params) => (await db.query(query, params)).rows[0]?.result;
  const call = (name, ...args) => sql(`select public.sdl_calendar_${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) as result`, ...args);
  const fail = (code, name, ...args) => assert.rejects(call(name, ...args), { code });
  const root = () => db.exec('reset role');
  async function login(user, session = user) {
    await root();
    await sql("select set_config('request.jwt.claims',$1,false)", JSON.stringify({ sub: user, session_id: session, aal: 'aal2' }));
    await db.exec('set role authenticated');
  }
  async function createActor() {
    const user = id();
    await sql('insert into auth.users(id,email) values ($1,$2)', user, `${user}@example.invalid`);
    await sql("insert into public.profiles(id,display_name) values ($1,'Fixture')", user);
    await sql('insert into auth.sessions(id,user_id) values ($1,$1)', user);
    return user;
  }
  async function service() {
    await root();
    await db.exec("select set_config('request.jwt.claims','{}',false); set role service_role");
  }
  await db.exec(await read('./platform-admin/baseline.sql'));
  for (const name of ['20261218111645_sdl004_create_team', '20261218112249_sdl004_staff_invitations']) {
    await db.exec(await read(`../supabase/migrations/${name}.sql`));
  }
  await db.exec('revoke execute on function sdl_auth_before_user_created(jsonb) from public; grant execute on function sdl_auth_before_user_created(jsonb) to supabase_auth_admin');
  for (const name of [
    '20261219090000_sdl004_pa02_onboarding', '20261219090100_sdl004_pa03_platform_reads',
    '20261219090200_sdl004_pa02_registration_gate', '20261219090300_sdl004_calendar',
  ]) await db.exec(await read(`../supabase/migrations/${name}.sql`));
  const postflight = await db.query(await read('../backend/release/calendar/postflight.sql'));
  assert.deepEqual(postflight.rows, [{ expected_rpc_grants: true, private_schema: true, calendar_rls: true }]);
  const [org, otherOrg, team, otherTeam, otherClubTeam, binding, otherBinding] = Array.from({ length: 7 }, id);
  const [admin, manager, coach, guardian, platform] = await Promise.all(Array.from({ length: 5 }, createActor));
  await sql("insert into organizations(id,name,slug) values ($1,'Club','club'),($2,'Other','other')", org, otherOrg);
  await sql("insert into teams(id,organization_id,name,slug) values ($1,$4,'Team','team'),($2,$4,'Other Team','other-team'),($3,$5,'Cross Club','cross-club')", team, otherTeam, otherClubTeam, org, otherOrg);
  await sql("insert into organization_memberships(organization_id,user_id,role,status) values ($1,$2,'admin','active'),($1,$3,'staff','active'),($1,$4,'staff','active')", org, admin, manager, coach);
  await sql("insert into team_memberships(team_id,user_id,role,status) values ($1,$2,'manager','active'),($1,$2,'coach','active'),($1,$3,'coach','active'),($1,$4,'parent','active')", team, manager, coach, guardian);
  const player = id();
  const athlete = id();
  await sql('insert into players(id,organization_id,athlete_id) values ($1,$2,$3)', player, org, athlete);
  await sql("insert into athlete_guardians(athlete_id,user_id,status) values ($1,$2,'verified')", athlete, guardian);
  await sql("insert into player_team_memberships values ($1,$2,$3,'active',current_date,null)", player, org, team);
  await sql("insert into sdl_club_enrollments values ($1,$2,'active',now(),null)", athlete, org);
  await sql('insert into sdl_rbac_v5.platform_admin_grants(user_id) values ($1)', platform);
  await sql("insert into sdl_calendar.bindings(id,team_id,provider_calendar,label,approved) values ($1,$2,'private-source','Approved calendar',true),($3,$4,'other-source','Other calendar',false)", binding, team, otherBinding, otherTeam);
  await login(platform);
  assert.deepEqual((await call('home')).teams, []);
  await fail('42501', 'team', team);
  await fail('42501', 'job_claim');
  await assert.rejects(sql('select * from sdl_calendar.bindings'), { code: '42501' });
  await login(coach);
  await fail('42501', 'settings', team);
  await fail('42501', 'refresh', team, id());
  await login(guardian);
  assert.equal((await call('team', team)).teams[0].state, 'not_configured');
  await fail('42501', 'home', [team, otherTeam]);
  await fail('42501', 'home', [otherClubTeam]);
  await login(manager, id());
  await fail('PT401', 'team', team);
  await login(admin);
  await fail('42501', 'configure', team, otherBinding, '0', id());
  await fail('42501', 'configure', otherTeam, otherBinding, '0', id());
  await login(manager);
  await fail('42501', 'settings', otherTeam);
  const request = id();
  const configured = await call('configure', team, binding, '0', request);
  assert.equal(configured.version, '1');
  assert.equal(configured.teams[0].state, 'syncing');
  assert.deepEqual(await call('configure', team, binding, '0', request), configured);
  await fail('PT409', 'configure', team, null, '0', request);
  assert.ok(!JSON.stringify(configured).includes('private-source'));
  await call('refresh', team, id()); // coalesce with the initial connection job
  await service();
  await fail('PT400', 'job_schedule', '2000-01-01T06:00:00Z');
  let job = await call('job_claim');
  assert.equal(job.calendarId, 'private-source');
  assert.equal(await call('job_claim'), null);
  const finish = (lease, events, failure = null) => call('job_finish', lease.teamId, lease.version, lease.lease, events, failure);
  const first = new Date(Date.now() + 86400000);
  const evt = (source, hour) => ({
    id: source, title: 'Fixture practice', allDay: false,
    startsAt: new Date(+first + hour * 3600000).toISOString(),
    endsAt: new Date(+first + (hour + 1) * 3600000).toISOString(),
  });
  const events = [evt('source-a', 0), evt('source-b', 2), evt('source-c', 4), evt('source-d', 6)];
  assert.equal(await finish(job, events), true);
  assert.equal(await finish(job, []), false);
  await login(guardian);
  const home = await call('home', [team, team]);
  assert.equal(home.teams.length, 1);
  assert.equal(home.events.length, 3);
  assert.equal(home.teams[0].state, 'ready');
  assert.ok(!JSON.stringify(home).includes('source-a'));
  const page = await call('team', team, null, 1);
  assert.ok(page.nextCursor);
  assert.equal((await call('team', team, page.nextCursor, 50)).events.length, 3);
  await fail('PT400', 'team', team, 'not base64?', 10);

  await root();
  await sql('update sdl_calendar.connections set last_manual=null where team_id=$1', team);
  await login(manager);
  const refreshRequest = id();
  const refresh = await call('refresh', team, refreshRequest);
  assert.deepEqual(await call('refresh', team, refreshRequest), refresh);
  await assert.rejects(call('refresh', team, id()), error => error.code === 'PT429' && !!JSON.parse(error.detail).retryAt);
  await service();
  job = await call('job_claim');
  assert.equal(await finish(job, null, 'temporary'), true);
  await login(coach);
  assert.equal((await call('team', team)).teams[0].state, 'stale');
  assert.equal((await call('team', team)).events.length, 4);
  await root();
  await sql("update sdl_calendar.jobs set available_at=now() where team_id=$1", team);
  await service();
  job = await call('job_claim');
  await assert.rejects(finish(job, [events[0], events[0]]), { code: '21000' });
  const expired = job;
  await root();
  await sql("update sdl_calendar.jobs set lease_expires=now()-interval '1 second' where team_id=$1", team);
  await service();
  job = await call('job_claim');
  assert.notEqual(job.lease, expired.lease);
  assert.equal(await finish(expired, events), false);
  assert.equal(await finish(job, [evt('source-a', 8)]), true);
  await login(coach);
  await fail('PT409', 'team', team, page.nextCursor, 1);
  const moved = await call('team', team);
  assert.equal(moved.events.length, 1);
  assert.equal(moved.events[0].id, home.events[0].id);

  await root();
  await sql("update sdl_calendar.connections set last_success=now()-interval '10 hours', last_manual=null where team_id=$1", team);
  await login(guardian);
  assert.equal((await call('team', team)).teams[0].state, 'stale');
  await root();
  await sql("update sdl_calendar.connections set last_success=now()-interval '24 hours' where team_id=$1", team);
  await login(guardian);
  assert.equal((await call('team', team)).events.length, 0);
  await login(manager);
  await call('refresh', team, id());
  await root();
  await sql("update team_memberships set status='revoked' where team_id=$1 and user_id=$2 and role='manager'", team, manager);
  await service();
  assert.equal(await call('job_claim'), null);
  await login(manager);
  assert.equal((await call('team', team)).teams.length, 1); // Independently holds coach access.
  await fail('42501', 'refresh', team, id());
  await login(admin);
  await root();
  await sql('update sdl_calendar.connections set last_manual=null where team_id=$1', team);
  await login(admin);
  await call('refresh', team, id());
  await service();
  job = await call('job_claim');
  await root();
  await sql('delete from auth.sessions where id=$1', admin);
  await service();
  assert.equal(await finish(job, events), false);
  await login(admin);
  await fail('PT401', 'settings', team);
  await root();
  await sql('insert into auth.sessions(id,user_id) values ($1,$1)', admin);
  await sql('update sdl_calendar.connections set last_manual=null,last_success=now() where team_id=$1', team);
  await login(admin);
  await call('refresh', team, id());
  await service();
  job = await call('job_claim');
  assert.equal(await finish(job, null, 'source_lost'), true);
  await login(guardian);
  assert.equal((await call('team', team)).teams[0].state, 'unavailable');
  assert.deepEqual((await call('team', team)).events, []);
  await root();
  await sql('update sdl_calendar.connections set last_manual=null where team_id=$1', team);
  await login(admin);
  await call('refresh', team, id());
  await service();
  job = await call('job_claim');
  await login(admin);
  assert.equal((await call('configure', team, null, '1', id())).version, '2');
  await service();
  assert.equal(await finish(job, events), false);
  await login(admin);
  await call('configure', team, binding, '2', id());
  await service();
  job = await call('job_claim');
  await root();
  await sql("update teams set status='archived' where id=$1", team);
  await service();
  assert.equal(await finish(job, events), false);
  await login(guardian);
  await fail('42501', 'team', team);
  await root();
  await db.exec(await read('../backend/release/calendar/rollback.sql'));
  await login(admin);
  await fail('42501', 'home');
  await service();
  await fail('42501', 'job_claim');
});
