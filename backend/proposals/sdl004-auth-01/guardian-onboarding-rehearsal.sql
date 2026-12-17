-- DISPOSABLE CLONE ONLY. Apply reviewed candidate SQL first, never run against hosted staging.
-- Requires existing isolated SDL synthetic fixture batch (QA Club A/B, teams A1/A2/B1, jerseys 60-65).
-- Tests simulate authenticated database context; they are not signed Auth/PostgREST/browser tests.
BEGIN;
SET LOCAL statement_timeout='90s';
SELECT set_config('sdl.qa_batch','sdlqa-20261127-131024-puohl0y',true);
DO $test$
DECLARE b text:=current_setting('sdl.qa_batch'); team uuid; other_team uuid; org uuid; p1 uuid; p2 uuid; foreign_player uuid;
 manager uuid; coach uuid; wrong_manager uuid; existing_guardian uuid; new_user uuid:=gen_random_uuid(); uid uuid; sid uuid;
 new_email text:='auth01-'||new_user::text||'@example.test'; receipt jsonb; preview jsonb; fresh jsonb; token text; iid uuid; t2 text;
 expired_token text; revoked_token text; rotated_token text; old_token text; expired_id uuid; revoked_id uuid; rotated_id uuid;
 notice text:='SYNTHETIC TEST ONLY: Privacy acknowledgment and guardian declaration'; digest text; failed boolean;
BEGIN
 IF b NOT LIKE 'sdlqa-%' THEN RAISE EXCEPTION 'Synthetic fixtures required'; END IF;
 SELECT id INTO STRICT org FROM public.organizations WHERE slug=b||'-club-a';
 SELECT id INTO STRICT team FROM public.teams WHERE slug=b||'-team-a1' AND organization_id=org;
 SELECT id INTO STRICT other_team FROM public.teams WHERE slug=b||'-team-a2' AND organization_id=org;
 SELECT id INTO STRICT p1 FROM public.players WHERE organization_id=org AND jersey='60';
 SELECT id INTO STRICT p2 FROM public.players WHERE organization_id=org AND jersey='61';
 SELECT p.id INTO STRICT foreign_player FROM public.players p JOIN public.organizations o ON o.id=p.organization_id WHERE o.slug=b||'-club-b' AND p.jersey='64';
 SELECT id INTO STRICT manager FROM auth.users WHERE email=b||'.manager.a1@example.com';
 SELECT id INTO STRICT coach FROM auth.users WHERE email=b||'.coach.a1@example.com';
 SELECT id INTO STRICT wrong_manager FROM auth.users WHERE email=b||'.manager.a2@example.com';
 SELECT id INTO STRICT existing_guardian FROM auth.users WHERE email=b||'.coach.parent@example.com';
 IF EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_notices WHERE active) THEN RAISE EXCEPTION 'Run on pre-activation clone'; END IF;
 digest:=encode(extensions.digest(convert_to(notice,'UTF8'),'sha256'),'hex');
 INSERT INTO sdl_rbac_v5.onboarding_notices(version,notice_text,digest,active) VALUES('qa-only',notice,digest,true);
 IF has_function_privilege('authenticated','public.sdl_004_pilot_redeem_invitation(text)','EXECUTE') OR has_function_privilege('anon','public.sdl_auth_onboarding_preview(text)','EXECUTE') OR has_table_privilege('authenticated','sdl_rbac_v5.onboarding_groups','SELECT') THEN RAISE EXCEPTION 'Unauthorized path exposed'; END IF;
 IF public.sdl_auth_before_user_created(jsonb_build_object('user',jsonb_build_object('email',new_email,'app_metadata',jsonb_build_object('provider','email'))))->'error' IS NULL THEN RAISE EXCEPTION 'Uninvited signup allowed'; END IF;
 INSERT INTO auth.users(id,aud,role,email,email_confirmed_at,created_at,updated_at) VALUES(new_user,'authenticated','authenticated',new_email,now(),now(),now());
 IF EXISTS(SELECT 1 FROM public.profiles WHERE id=new_user) THEN RAISE EXCEPTION 'Unexpected automatic app profile'; END IF;
 -- Manager issues only to current assigned team. Cross-club batch must be atomic.
 sid:=gen_random_uuid(); INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal,not_after) VALUES(sid,manager,now(),now(),'aal1',now()+interval '5 minutes');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',manager,'session_id',sid,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_issue(team,ARRAY[p1,foreign_player],new_email,'QA Parent','parent',NULL); EXCEPTION WHEN insufficient_privilege THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Cross-club issuance allowed'; END IF;
 receipt:=public.sdl_auth_onboarding_issue(team,ARRAY[p1,p2],new_email,'QA Parent','parent','+85212345678');
 iid:=(receipt->>'id')::uuid;token:=receipt->>'token';
 RESET ROLE;
 IF (SELECT count(*) FROM sdl_rbac_v5.onboarding_members WHERE group_id=iid)<>2 OR (SELECT count(*) FROM sdl_rbac_v5.onboarding_groups WHERE target_email=new_email)<>1 THEN RAISE EXCEPTION 'Batch not atomic'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups WHERE id=iid AND token_hash=encode(extensions.digest(convert_to(token,'UTF8'),'sha256'),'hex') AND token_hash<>token) THEN RAISE EXCEPTION 'Token storage incorrect'; END IF;
 IF public.sdl_auth_before_user_created(jsonb_build_object('user',jsonb_build_object('email',new_email,'app_metadata',jsonb_build_object('provider','google'))))<>'{}'::jsonb THEN RAISE EXCEPTION 'Invited provider denied'; END IF;
 -- Prepare negative cases without changing the successful invitation.
 SET LOCAL ROLE authenticated;
 receipt:=public.sdl_auth_onboarding_issue(team,ARRAY[p1],new_email,'QA Expired','parent',NULL);
 expired_token:=receipt->>'token'; expired_id:=(receipt->>'id')::uuid;
 receipt:=public.sdl_auth_onboarding_issue(team,ARRAY[p1],new_email,'QA Revoked','parent',NULL);
 revoked_token:=receipt->>'token'; revoked_id:=(receipt->>'id')::uuid;
 PERFORM public.sdl_auth_onboarding_revoke(revoked_id,1);
 receipt:=public.sdl_auth_onboarding_issue(team,ARRAY[p1],new_email,'QA Rotated','parent',NULL);
 old_token:=receipt->>'token'; rotated_id:=(receipt->>'id')::uuid;
 receipt:=public.sdl_auth_onboarding_rotate(rotated_id,1);
 rotated_token:=receipt->>'token';
 IF rotated_token=old_token OR (receipt->>'revision')::integer<>2 THEN RAISE EXCEPTION 'Rotation failure'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_rotate(rotated_id,2); EXCEPTION WHEN SQLSTATE 'PT429' THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Rotation cooldown bypass'; END IF;
 RESET ROLE;
 UPDATE sdl_rbac_v5.onboarding_groups SET expires_at=now()-interval '1 second' WHERE id=expired_id;
 IF NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups WHERE id=revoked_id AND revoked_at IS NOT NULL) THEN RAISE EXCEPTION 'Revocation missing'; END IF;
 IF EXISTS(SELECT 1 FROM public.sdl_guardian_invitations i JOIN sdl_rbac_v5.onboarding_members m ON m.invitation_id=i.id WHERE m.group_id=revoked_id AND i.revoked_at IS NULL) THEN RAISE EXCEPTION 'Legacy member not revoked'; END IF;
 FOR uid IN SELECT unnest(ARRAY[coach,wrong_manager]) LOOP
  sid:=gen_random_uuid(); INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal,not_after) VALUES(sid,uid,now(),now(),'aal1',now()+interval '5 minutes');
  PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',uid,'session_id',sid,'role','authenticated','aal','aal1')::text,true);
  SET LOCAL ROLE authenticated;
  failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_issue(team,ARRAY[p1],new_email,'QA Parent','parent',NULL); EXCEPTION WHEN insufficient_privilege THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Unauthorized issuance'; END IF;
  failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(token); EXCEPTION WHEN insufficient_privilege THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Forwarded token disclosed player'; END IF;
  RESET ROLE;
 END LOOP;
 sid:=gen_random_uuid(); INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal,not_after) VALUES(sid,new_user,now(),now(),'aal1',now()+interval '5 minutes');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',new_user,'session_id',sid,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 IF public.sdl_004_session_active() THEN RAISE EXCEPTION 'New auth user already app active'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(expired_token); EXCEPTION WHEN SQLSTATE 'PT410' THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Expired invite accepted'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(revoked_token); EXCEPTION WHEN SQLSTATE 'PT410' THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Revoked invite accepted'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(old_token); EXCEPTION WHEN insufficient_privilege THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Rotated old token accepted'; END IF;
 preview:=public.sdl_auth_onboarding_preview(rotated_token);
 IF jsonb_array_length(preview->'players')<>1 THEN RAISE EXCEPTION 'Rotated preview incorrect'; END IF;
 RESET ROLE;
 UPDATE auth.users SET email_confirmed_at=NULL WHERE id=new_user;
 SET LOCAL ROLE authenticated;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(token); EXCEPTION WHEN insufficient_privilege THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Unverified email accepted'; END IF;
 RESET ROLE;
 UPDATE auth.users SET email_confirmed_at=now() WHERE id=new_user;
 SET LOCAL ROLE authenticated;
 preview:=public.sdl_auth_onboarding_preview(token);
 IF jsonb_array_length(preview->'players')<>2 THEN RAISE EXCEPTION 'Preview missing players'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_confirm(token,(preview->>'preview_id')::uuid,ARRAY[p1,p2],'qa-only',digest,false,true,'QA Parent','en',NULL); EXCEPTION WHEN invalid_parameter_value THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Consent bypass'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_confirm(token,(preview->>'preview_id')::uuid,ARRAY[p1],'qa-only',digest,true,true,'QA Parent','en',NULL); EXCEPTION WHEN invalid_parameter_value THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Subset confirmation allowed'; END IF;
 RESET ROLE;
 IF EXISTS(SELECT 1 FROM public.athlete_guardians WHERE user_id=new_user) OR EXISTS(SELECT 1 FROM public.profiles WHERE id=new_user) THEN RAISE EXCEPTION 'Access before confirmation'; END IF;
 SET LOCAL ROLE authenticated;
 fresh:=public.sdl_auth_onboarding_confirm(token,(preview->>'preview_id')::uuid,ARRAY[p1,p2],'qa-only',digest,true,true,'QA Parent','en','+85212345678');
 IF fresh->>'linked'<>'true' OR NOT public.sdl_004_session_active() THEN RAISE EXCEPTION 'Activation failure'; END IF;
 failed:=false; BEGIN PERFORM public.sdl_auth_onboarding_preview(token); EXCEPTION WHEN SQLSTATE 'PT409' THEN failed:=true; END; IF NOT failed THEN RAISE EXCEPTION 'Single use bypass'; END IF;
 RESET ROLE;
 IF (SELECT count(*) FROM public.athlete_guardians WHERE user_id=new_user AND status='verified')<>2 OR (SELECT count(*) FROM public.team_memberships WHERE user_id=new_user AND role='parent' AND status='active')<>1 THEN RAISE EXCEPTION 'Relationship count mismatch'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_receipts WHERE group_id=iid AND user_id=new_user AND notice_digest=digest) THEN RAISE EXCEPTION 'Consent missing'; END IF;
 IF NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_account_details WHERE user_id=new_user AND mobile='+85212345678' AND NOT mobile_verified) THEN RAISE EXCEPTION 'Unverified phone integrity failure'; END IF;
 -- Existing multi-role account: keep original profile and existing guardian/coach roles.
 sid:=gen_random_uuid(); INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal,not_after) VALUES(sid,manager,now(),now(),'aal1',now()+interval '5 minutes');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',manager,'session_id',sid,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 receipt:=public.sdl_auth_onboarding_issue(team,ARRAY[p1],b||'.coach.parent@example.com','QA Existing Parent','parent',NULL);
 t2:=receipt->>'token';
 RESET ROLE;
 sid:=gen_random_uuid(); INSERT INTO auth.sessions(id,user_id,created_at,updated_at,aal,not_after) VALUES(sid,existing_guardian,now(),now(),'aal1',now()+interval '5 minutes');
 PERFORM set_config('request.jwt.claims',jsonb_build_object('sub',existing_guardian,'session_id',sid,'role','authenticated','aal','aal1')::text,true);
 SET LOCAL ROLE authenticated;
 preview:=public.sdl_auth_onboarding_preview(t2);
 PERFORM public.sdl_auth_onboarding_confirm(t2,(preview->>'preview_id')::uuid,ARRAY[p1],'qa-only',digest,true,true,'QA Existing Parent','en',NULL);
 RESET ROLE;
 IF NOT EXISTS(SELECT 1 FROM public.team_memberships WHERE user_id=existing_guardian AND team_id=team AND role='coach' AND status='active') OR (SELECT count(*) FROM public.athlete_guardians WHERE user_id=existing_guardian AND status='verified')<>2 THEN RAISE EXCEPTION 'Dual role or prior child lost'; END IF;
END; $test$;
ROLLBACK;
-- Additional mandatory signed-provider tests: repeat denial cases via real signed sessions,
-- session revocation and concurrent redemption, provider OAuth/OTP/password/recovery,
-- verified-email automatic linking and manual linking, admin provisioning, SMTP.
