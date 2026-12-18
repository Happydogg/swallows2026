-- Apply as one transaction after disabling PA clients and the dedicated mail endpoint.
-- Keep receipts, invitation history, request keys and audit events for forward recovery.
DO $guard$
BEGIN
 IF (SELECT prosrc FROM pg_proc WHERE oid='public.sdl_auth_before_user_created(jsonb)'::regprocedure)
    IS DISTINCT FROM $expected$
DECLARE mail text:=lower(btrim(event->'user'->>'email')); provider text:=event->'user'->'app_metadata'->>'provider';
BEGIN
 IF mail IS NOT NULL AND length(mail)<=254 AND provider IN('email','google')
 AND coalesce(event->'user'->>'is_anonymous','false')='false'
 AND (EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups g
 JOIN sdl_rbac_v5.registration_acceptances a ON a.group_id=g.id AND a.revision=g.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE g.target_email=mail AND a.bound_user IS NULL AND a.expires_at>now() AND sdl_rbac_v5.onboarding_group_valid(g.id))
 OR EXISTS(
 SELECT FROM sdl_rbac_v5.staff_invitations i
 JOIN sdl_rbac_v5.staff_registration_receipts a ON a.invitation_id=i.id AND a.revision=i.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE i.target_email=mail AND i.issuer_capacity='club_admin' AND a.bound_user IS NULL AND a.expires_at>now()
 AND sdl_rbac_v5.staff_invite_valid(i.id)
 AND NOT EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=mail AND u.deleted_at IS NULL))
 OR EXISTS(
 SELECT FROM sdl_rbac_v5.pa_invites i
 JOIN sdl_rbac_v5.pa_receipts a ON a.invitation_id=i.id AND a.revision=i.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE i.target_email=mail AND i.original_user IS NULL AND a.bound_user IS NULL AND a.expires_at>now()
 AND sdl_rbac_v5.pa_valid(i.id)
 AND NOT EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=mail AND u.deleted_at IS NULL)))
 THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration requires a valid invitation and current legal acceptance.'));
END; $expected$
 THEN RAISE EXCEPTION 'Hook drift. Reconcile before replacing.'; END IF;
END $guard$;
CREATE OR REPLACE FUNCTION public.sdl_auth_before_user_created(event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE mail text:=lower(btrim(event->'user'->>'email')); provider text:=event->'user'->'app_metadata'->>'provider';
BEGIN
 IF mail IS NOT NULL AND length(mail)<=254 AND provider IN('email','google')
 AND coalesce(event->'user'->>'is_anonymous','false')='false'
 AND (EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups g
 JOIN sdl_rbac_v5.registration_acceptances a ON a.group_id=g.id AND a.revision=g.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE g.target_email=mail AND a.bound_user IS NULL AND a.expires_at>now() AND sdl_rbac_v5.onboarding_group_valid(g.id))
 OR EXISTS(
 SELECT FROM sdl_rbac_v5.staff_invitations i
 JOIN sdl_rbac_v5.staff_registration_receipts a ON a.invitation_id=i.id AND a.revision=i.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE i.target_email=mail AND i.issuer_capacity='club_admin' AND a.bound_user IS NULL AND a.expires_at>now()
 AND sdl_rbac_v5.staff_invite_valid(i.id)
 AND NOT EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=mail AND u.deleted_at IS NULL)))
 THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration requires a valid invitation and current legal acceptance.'));
END; $function$;
UPDATE sdl_rbac_v5.pa_invites SET revoked_at=now() WHERE revoked_at IS NULL AND redeemed_at IS NULL;
DROP FUNCTION public.sdl_pa_activity(bigint,int);
DROP FUNCTION public.sdl_pa_invites(uuid,uuid,int);
DROP FUNCTION public.sdl_pa_roles(uuid,text,int);
DROP FUNCTION public.sdl_pa_accounts(text,text,uuid,uuid,int);
DROP FUNCTION public.sdl_pa_club(uuid,uuid,int);
DROP FUNCTION public.sdl_pa_clubs(text,uuid,int);
DROP FUNCTION public.sdl_pa_overview();
DROP FUNCTION sdl_rbac_v5.pa_club_summary(uuid);
DROP FUNCTION sdl_rbac_v5.pa_page(jsonb,int);
DROP FUNCTION sdl_rbac_v5.pa_read(text,int,text);
DROP FUNCTION public.sdl_pa_invite_accept(text,int,text,text);
DROP FUNCTION public.sdl_pa_invite_preview(text);
DROP FUNCTION sdl_rbac_v5.pa_recipient(text);
DROP FUNCTION public.sdl_auth_pa_registration_accept(text,text,text,boolean);
DROP FUNCTION public.sdl_pa_invite_revoke(uuid,int,text);
DROP FUNCTION public.sdl_pa_invite_rotate(uuid,int,text);
DROP FUNCTION sdl_rbac_v5.pa_change(uuid,int,text,boolean);
DROP FUNCTION public.sdl_pa_invite_issue(uuid,text,uuid,text);
DROP FUNCTION sdl_rbac_v5.pa_valid(uuid);
DROP FUNCTION public.sdl_pa_set_admin(uuid,uuid,boolean,text);
DROP FUNCTION sdl_rbac_v5.pa_admin_action(uuid,uuid,uuid);
DROP FUNCTION public.sdl_pa_create_club(text,uuid,text);
DROP FUNCTION sdl_rbac_v5.pa_write(text);
DROP VIEW sdl_rbac_v5.pa_accounts;
DROP INDEX public.sdl_pa_active_club_name;
