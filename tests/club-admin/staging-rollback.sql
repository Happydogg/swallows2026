begin;
set local lock_timeout='2s'; set local statement_timeout='25s';
-- Rollback-only staging fixture. No credentials, tokens or sessions leave this transaction.
DO $test$
DECLARE
 org uuid; a1 uuid; a2 uuid; b1 uuid;
 ca uuid; tm uuid; target uuid; alternate uuid; outsider uuid; coach uuid; guardian uuid; otheradmin uuid; pa uuid;
 actor uuid; sid uuid:=gen_random_uuid(); page jsonb; item jsonb; outp jsonb; first_id uuid;
 team uuid; req uuid:=gen_random_uuid(); before_count int; mail text; token text; receipt text; vid uuid; fields jsonb; roles jsonb; v text; dg text; fake jsonb; fresh uuid:=gen_random_uuid(); four_role uuid;
BEGIN
 select id into strict org from public.organizations where slug='sdlqa-20261127-131024-puohl0y-club-a';
 select id into strict a1 from public.teams where organization_id=org and slug like '%-team-a1';
 select id into strict a2 from public.teams where organization_id=org and slug like '%-team-a2';
 select id into strict b1 from public.teams where slug='sdlqa-20261127-131024-puohl0y-team-b1';
 select id into strict ca from public.profiles where id::text like '9f6f4561%' and display_name like 'QA %';
 select id into strict tm from public.profiles where id::text like '8c5e7b75%' and display_name like 'QA %';
 select id into strict target from public.profiles where id::text like '09384101%' and display_name like 'QA %';
 select id into strict alternate from public.profiles where id::text like '3cf7ac5d%' and display_name like 'QA %';
 select id into strict outsider from public.profiles where id::text like 'c0425e5a%' and display_name like 'QA %';
 select id into strict coach from public.profiles where id::text like 'a0dcfac0%' and display_name like 'QA %';
 select id into strict guardian from public.profiles where id::text like '6a2eb1d2%' and display_name like 'QA %';
 select id into strict otheradmin from public.profiles where id::text like 'ef426539%' and display_name like 'QA %';
 select id into strict pa from public.profiles where id::text like '5e498756%' and display_name like 'QA %';
 select id into strict four_role from public.profiles where id::text like '6fa594c5%' and status='active'
 and exists(select from organization_memberships m where m.user_id=profiles.id and organization_id=org and role='admin' and status='active');
 -- Short-lived, uncommitted fixture, no Auth token or refresh token issued.
 create temporary table test_sessions on commit drop as select id user_id,gen_random_uuid() id from public.profiles where id=any(array[ca,tm,target,alternate,outsider,coach,guardian,otheradmin,pa,four_role]);
 insert into auth.sessions(id,user_id,created_at,updated_at,not_after)
 select id,user_id,now(),now(),now()+interval '2 minutes' from test_sessions;

 -- Rehearse the owner-confirmed dashboard path before any other fixture writes.
 -- Roll back this block separately so a revoked pair cannot affect later tests.
 begin
   select s.id into strict sid from test_sessions s where s.user_id=four_role;
   perform set_config('request.jwt.claims',jsonb_build_object('sub',four_role,'session_id',sid,'role','authenticated')::text,true);
   set local role authenticated;
   page:=public.sdl_v5_staff_directory(org,a1);
   if not exists (
     select from jsonb_array_elements(page->'members') member
     where member->>'id'=target::text and member->>'name'='QA coach.a2'
       and member->'assignments' @> jsonb_build_array(jsonb_build_object(
         'team_id',a1,'role','manager','allowed_action','grant'))
   ) then raise exception 'A1 manager candidate missing for four-role admin'; end if;
   begin
     perform public.sdl_v5_set_staff(a1,four_role,'manager',true,'QA self');
     raise exception 'four-role admin delegated to self';
   exception when sqlstate '22023' then null; end;
   perform public.sdl_v5_set_staff(a1,target,'manager',true,'QA four-role');
   perform public.sdl_v5_set_staff(a1,target,'manager',false,'QA four-role');
   perform public.sdl_v5_team_settings(a1,'QA A1 temporary rename',false,'QA four-role');
   reset role;
   if (select count(distinct e.action) from sdl_rbac_v5.events e
       where e.actor=four_role and e.team_id=a1 and e.organization_id=org
         and e.reason='QA four-role' and e.occurred_at>=now()
         and (e.action='team_updated' or
              (e.target_id=target and e.action in ('manager_assigned','manager_removed')))) <> 3
     or not exists (select from public.teams where id=a1 and name='QA A1 temporary rename' and status='active')
     or not exists (select from public.team_memberships where user_id=target and team_id=a2 and role='coach' and status='active')
   then raise exception 'four-role audit, rename or A2 role preservation failed'; end if;
   raise exception 'restore A1 baseline' using errcode='Z0002';
 exception when sqlstate 'Z0002' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 page:=public.sdl_v5_staff_directory(org,null,1);
 first_id:=(page->>'next_cursor')::uuid;
 if first_id is null or first_id is distinct from (page#>>'{members,0,id}')::uuid then raise exception 'bad first cursor'; end if;
 page:=public.sdl_v5_staff_directory(org,null,50,first_id);
 if page->>'next_cursor' is not null or (page#>>'{members,0,id}')::uuid<=first_id then raise exception 'bad next cursor'; end if;
  begin perform public.sdl_v5_set_staff(a1,ca,'coach',true,'test'); raise exception 'expected 22023 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '22023' then null; end;

  begin perform public.sdl_v5_set_staff(org,target,'club_admin',true,'test'); raise exception 'expected 42501 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_set_staff(a1,target,'manager',true,' '); raise exception 'expected 22023 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '22023' then null; end;

  begin perform public.sdl_v5_set_staff(a1,target,'manager',true,repeat('x',501)); raise exception 'expected 22023 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '22023' then null; end;

 perform public.sdl_v5_set_staff(a1,target,'manager',true,'x');
 perform public.sdl_v5_set_staff(a1,alternate,'coach',true,repeat('x',500));
 perform public.sdl_v5_set_staff(a1,alternate,'coach',false,'QA');
 perform public.sdl_v5_team_settings(a1,'QA rename',false,'QA');

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=tm;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tm,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 page:=public.sdl_v5_staff_directory(org,a1);
 if not exists(select from jsonb_array_elements(page->'members') x where x->>'id'=target::text and x->'assignments' @> '[{"role":"coach","allowed_action":"grant"}]') then raise exception 'manager candidate missing';end if;
  begin perform public.sdl_v5_staff_directory(org,a2); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_directory'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_set_staff(a2,target,'manager',true,'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_set_staff(a1,alternate,'manager',true,'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_team_settings(a1,'QA',true,'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_team_settings'; exception when sqlstate '42501' then null; end;

 perform public.sdl_v5_team_settings(a1,'QA manager rename',false,'QA');
 perform public.sdl_v5_set_staff(a1,target,'coach',true,'QA');

 reset role;
 insert into public.sdl_staff_permissions(id,user_id,organization_id,team_id,permission,active,granted_by,granted_at)
 values(gen_random_uuid(),target,org,a1,'family_contacts',true,ca,now());
 set local role authenticated;
 perform public.sdl_v5_set_staff(a1,target,'coach',false,'QA');
 reset role;
 if exists(select from public.sdl_staff_permissions where user_id=target and team_id=a1 and active) then raise exception 'permission not invalidated'; end if;
 set local role authenticated;
  begin perform public.sdl_v5_set_staff(a1,target,'coach',true,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_set_staff'; exception when sqlstate 'PT409' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 perform public.sdl_v5_set_staff(a1,target,'manager',false,'QA');
 reset role;
 if not exists(select from team_memberships where user_id=target and team_id=a2 and role='coach' and status='active') or not exists(select from sdl_rbac_v5.events ev where ev.actor=tm and target_id=target and action='coach_removed' and occurred_at>=now()) then raise exception 'audit or preservation';end if;
 foreach actor in array array[coach,guardian,otheradmin,pa,outsider] loop

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=actor;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_directory(org,a1); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_directory'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_set_staff(a1,target,'coach',true,'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_set_staff'; exception when sqlstate '42501' then null; end;

 end loop;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_create_team(org,'  ',req,'QA'); raise exception 'expected 22023 at %', 'public.sdl_v5_create_team'; exception when sqlstate '22023' then null; end;

  begin perform public.sdl_v5_create_team(org,repeat('x',121),req,'QA'); raise exception 'expected 22023 at %', 'public.sdl_v5_create_team'; exception when sqlstate '22023' then null; end;

 outp:=public.sdl_v5_create_team(org,' QA Alpha ',req,'QA');
 team:=(outp#>>'{team,id}')::uuid;
 if team is null or outp#>>'{team,slug}'<>'qa-alpha' then raise exception 'slug or id';end if;
 if public.sdl_v5_create_team(org,'QA Alpha',req,'QA')->>'created'<>'false' then raise exception 'replay';end if;
  begin perform public.sdl_v5_create_team(org,'QA Beta',req,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_create_team'; exception when sqlstate 'PT409' then null; end;

  begin perform public.sdl_v5_create_team(org,'qa ALPHA',gen_random_uuid(),'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_create_team'; exception when sqlstate 'PT409' then null; end;

  begin perform public.sdl_v5_team_settings(a1,' QA Alpha ',false,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_team_settings'; exception when sqlstate 'PT409' then null; end;

 perform public.sdl_v5_create_team(org,'QA--Alpha',gen_random_uuid(),'QA');
 perform public.sdl_v5_create_team(org,'野球',gen_random_uuid(),'QA');
 if not public.sdl_v5_account_context()->'teams' @> jsonb_build_array(jsonb_build_object('id',team)) then raise exception 'context';end if;
 perform public.sdl_v5_set_staff(team,target,'manager',true,'QA');
 perform public.sdl_v5_team_settings(team,'QA archived',true,'QA');
 perform public.sdl_v5_create_team(org,'QA archived',gen_random_uuid(),'QA');
 reset role;
 if not exists(select from sdl_rbac_v5.events e where e.actor=ca and team_id=team and action='team_created') then raise exception 'audit'; end if;
 foreach actor in array array[tm,otheradmin,coach,guardian,pa] loop

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=actor;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_create_team(org,'QA Beta',gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_create_team'; exception when sqlstate '42501' then null; end;

 end loop;

 reset role;
 select version,digest into strict v,dg from sdl_rbac_v5.onboarding_notices where active;
 select email into strict mail from auth.users where id=outsider;
 fields:=jsonb_build_array(jsonb_build_object('team_id',a1,'role','coach'),jsonb_build_object('team_id',a2,'role','manager'));

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_issue(org,mail,jsonb_build_array(jsonb_build_object('team_id',b1,'role','coach')),gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_staff_invite_issue(org,mail,jsonb_build_array(jsonb_build_object('team_id',a1,'role','club_admin')),gen_random_uuid(),'QA'); raise exception 'expected 22023 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate '22023' then null; end;

 item:=public.sdl_v5_staff_invite_issue(org,mail,fields,gen_random_uuid(),'QA');
 vid:=(item->>'id')::uuid; token:=item->>'token';
 page:=public.sdl_v5_staff_invite_list(org);
 if jsonb_array_length(page->'invitations')<1 or page::text like '%'||token||'%' then raise exception 'listing'; end if;
  begin perform public.sdl_v5_staff_invite_issue(org,mail,fields,gen_random_uuid(),'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate 'PT409' then null; end;

 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
 item:=public.sdl_v5_staff_invite_rotate(vid,1,'QA resend');
  begin perform public.sdl_v5_staff_invite_rotate(vid,1,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_staff_invite_rotate'; exception when sqlstate 'PT409' then null; end;

  begin perform public.sdl_v5_staff_invite_rotate(vid,2,'QA'); raise exception 'expected PT429 at %', 'public.sdl_v5_staff_invite_rotate'; exception when sqlstate 'PT429' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=coach;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',coach,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_preview(item->>'token'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_preview'; exception when sqlstate '42501' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=outsider;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',outsider,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_preview(token); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_preview'; exception when sqlstate '42501' then null; end;

 token:=item->>'token';
 outp:=public.sdl_v5_staff_invite_preview(token);
 if jsonb_array_length(outp->'assignments')<>2 then raise exception 'preview';end if;
  begin perform public.sdl_v5_staff_invite_accept(token,2,receipt,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_staff_invite_accept'; exception when sqlstate 'PT409' then null; end;

 set local role anon;
 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
 set local role authenticated;
 outp:=public.sdl_v5_staff_invite_accept(token,2,receipt,'QA');
 if outp->>'status'<>'accepted' then raise exception 'accept';end if;
  begin perform public.sdl_v5_staff_invite_accept(token,2,receipt,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_staff_invite_accept'; exception when sqlstate 'PT409' then null; end;

 reset role;
 if (select count(*) from team_memberships where user_id=outsider and status='active' and team_id in(a1,a2))<>2
 or not exists(select from organization_memberships where user_id=outsider and organization_id=org and status='active' and role='staff')
 or not exists(select from sdl_rbac_v5.events e where e.actor=outsider and e.target_id=vid and action='staff_invite_accepted')
 then raise exception 'lost staff grant';end if;
 select email into strict mail from auth.users where id=guardian;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=tm;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tm,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_issue(org,mail,fields,gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate '42501' then null; end;

 roles:=jsonb_build_array(fields->0);
 item:=public.sdl_v5_staff_invite_issue(org,mail,roles,gen_random_uuid(),'QA');
 token:=item->>'token'; vid:=(item->>'id')::uuid;
 page:=public.sdl_v5_staff_invite_list(org,a1);
 if not page->'invitations' @> jsonb_build_array(jsonb_build_object('id',vid)) then raise exception 'manager list'; end if;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=guardian;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',guardian,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
 perform public.sdl_v5_staff_invite_accept(token,1,receipt,'QA');
 reset role;
 if not exists(select from team_memberships where user_id=guardian and role='parent' and status='active' and team_id=a1)
 or not exists(select from team_memberships where user_id=guardian and role='coach' and status='active' and team_id=a1) then raise exception 'guardian role lost'; end if;
 select email into strict mail from auth.users where id=ca;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_issue(org,mail,roles,gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate '42501' then null; end;

 mail:='staff-'||gen_random_uuid()||'@example.invalid';
 fake:=jsonb_build_object('user',jsonb_build_object('email',mail,'app_metadata',jsonb_build_object('provider','email')));
 item:=public.sdl_v5_staff_invite_issue(org,mail,roles,gen_random_uuid(),'QA');
 token:=item->>'token'; vid:=(item->>'id')::uuid;
 reset role;
 if public.sdl_auth_before_user_created(fake)='{}'::jsonb then raise exception 'registration before receipt';end if;
 set local role anon;
 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
 reset role;
 if public.sdl_auth_before_user_created(fake)<>'{}'::jsonb then raise exception 'registration blocked';end if;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 perform public.sdl_v5_staff_invite_revoke(vid,1,'QA');
 reset role;
 if public.sdl_auth_before_user_created(fake)='{}'::jsonb then raise exception 'revoked registration';end if;

 -- Model the verified identity returned by Auth, inside the rollback fixture only.
 -- No public registration, password, provider identity, access token or email.

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 mail:='new-'||fresh||'@example.invalid';
 fake:=jsonb_build_object('user',jsonb_build_object('email',mail,'app_metadata',jsonb_build_object('provider','email')));
 roles:=jsonb_build_array(jsonb_build_object('team_id',a1,'role','manager'),jsonb_build_object('team_id',a2,'role','coach'));
 item:=public.sdl_v5_staff_invite_issue(org,mail,roles,gen_random_uuid(),'QA');
 token:=item->>'token';
 set local role anon;
 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
 reset role;
 if public.sdl_auth_before_user_created(fake)<>'{}'::jsonb then raise exception 'registration not allowed';end if;
 insert into auth.users(id,email,email_confirmed_at,created_at,updated_at) values(fresh,mail,now(),now(),now());
 insert into test_sessions(user_id,id) values(fresh,gen_random_uuid());
 insert into auth.sessions(id,user_id,created_at,updated_at,not_after) select id,user_id,now(),now(),now()+interval '2 minutes' from test_sessions where user_id=fresh;
 if public.sdl_auth_before_user_created(fake)='{}'::jsonb then raise exception 'duplicate identity';end if;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=fresh;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',fresh,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_accept(token,1,null,'Test'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_accept'; exception when sqlstate '42501' then null; end;

 perform public.sdl_v5_staff_invite_accept(token,1,receipt,'QA external staff');
 if not public.sdl_v5_account_context()->'roles' @> '["coach","manager"]'::jsonb then raise exception 'external context'; end if;
 reset role;
 if (select count(*) from profiles where id=fresh)<>1 or exists(select from athlete_guardians where user_id=fresh) then raise exception 'unexpected profile'; end if;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 perform public.sdl_v5_set_staff(a1,fresh,'manager',false,'QA');
 perform public.sdl_v5_set_staff(a2,fresh,'coach',false,'QA');
 reset role;
 if exists(select from organization_memberships where user_id=fresh and status='active') then raise exception 'staff prerequisite survived'; end if;

 reset role;
 select email into strict mail from auth.users where id=target;
 fields:=jsonb_build_array(jsonb_build_object('team_id',a1,'role','coach'),jsonb_build_object('team_id',a2,'role','coach'));

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 item:=public.sdl_v5_staff_invite_issue(org,mail,fields,gen_random_uuid(),'QA');
 vid:=(item->>'id')::uuid; token:=item->>'token';

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=target;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',target,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 receipt:=public.sdl_auth_staff_registration_accept(token,v,dg,true)->>'acceptance_token';
  begin perform public.sdl_v5_staff_invite_accept(token,1,receipt,'QA'); raise exception 'expected PT409 at %', 'public.sdl_v5_staff_invite_accept'; exception when sqlstate 'PT409' then null; end;

 reset role;
 if exists(select from team_memberships where user_id=target and team_id=a1 and status='active') then raise exception 'partial role creation'; end if;
 update sdl_rbac_v5.staff_invitations set expires_at=now()-interval '1 second' where id=vid;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=target;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',target,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_preview(token); raise exception 'expected PT410 at %', 'public.sdl_v5_staff_invite_preview'; exception when sqlstate 'PT410' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=tm;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tm,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 item:=public.sdl_v5_staff_invite_issue(org,mail,jsonb_build_array(fields->0),gen_random_uuid(),'QA');
 token:=item->>'token';
 reset role;
 update team_memberships set status='revoked' where team_id=a1 and user_id=tm and role='manager';

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=target;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',target,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_invite_preview(token); raise exception 'expected PT410 at %', 'public.sdl_v5_staff_invite_preview'; exception when sqlstate 'PT410' then null; end;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=tm;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',tm,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_directory(org,a1); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_directory'; exception when sqlstate '42501' then null; end;

 reset role;
 update auth.sessions set not_after=now()-interval '1 minute' where id=(select id from test_sessions where user_id=ca);

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=ca;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',ca,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

  begin perform public.sdl_v5_staff_directory(org); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_directory'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_create_team(org,'QA Beta',gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_create_team'; exception when sqlstate '42501' then null; end;

  begin perform public.sdl_v5_staff_invite_issue(org,mail,fields,gen_random_uuid(),'QA'); raise exception 'expected 42501 at %', 'public.sdl_v5_staff_invite_issue'; exception when sqlstate '42501' then null; end;

 reset role;

 reset role;
 select s.id into strict sid from test_sessions s where s.user_id=four_role;
 perform set_config('request.jwt.claims',jsonb_build_object('sub',four_role,'session_id',sid,'role','authenticated')::text,true);
 set local role authenticated;

 if not (public.sdl_v5_account_context()->'roles' @> '["guardian","club_admin","manager","coach"]'::jsonb)
 then raise exception 'four role scope'; end if;
 page:=public.sdl_v5_staff_directory(org,a1);
 if page->'members' @> jsonb_build_array(jsonb_build_object('id',four_role)) then raise exception 'self in directory';end if;
 reset role;
 raise exception 'undo synthetic changes' using errcode='Z0001';
exception when sqlstate 'Z0001' then null;
END $test$;
select 'passed and rolled back' result;
rollback;
