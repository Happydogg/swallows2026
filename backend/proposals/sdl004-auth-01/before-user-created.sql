-- Candidate Auth hook; install and enable only with separate approval.
-- No profile or guardian relationship is created by signup.
BEGIN;
CREATE FUNCTION public.sdl_auth_before_user_created(event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE mail text:=lower(btrim(event->'user'->>'email'));
 provider text:=event->'user'->'app_metadata'->>'provider';
BEGIN
 IF mail IS NOT NULL AND length(mail)<=254 AND provider IN('email','google')
 AND coalesce(event->'user'->>'is_anonymous','false')='false'
 AND EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups g WHERE g.target_email=mail AND sdl_rbac_v5.onboarding_group_valid(g.id))
 THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration requires a valid Sideline Diary invitation.'));
END $$;
REVOKE ALL ON FUNCTION public.sdl_auth_before_user_created(jsonb) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.sdl_auth_before_user_created(jsonb) TO supabase_auth_admin;
COMMIT;
-- Dashboard Auth Hooks: Before User Created -> public.sdl_auth_before_user_created.
-- This hook is a signup admission control only. Existing accounts are not merged,
-- nor does a successful Auth signup authorize application data.
-- Test admin/staff provisioning independently; a non-invited new staff account
-- will be denied by this hook unless a separate approved provisioning route exists.
