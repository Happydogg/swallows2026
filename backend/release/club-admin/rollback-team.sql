-- Disable the new entry point before restoring the old settings contract.
-- Retain idempotency receipts, teams and events for reconciliation.
DROP FUNCTION public.sdl_v5_create_team(uuid,text,uuid,text);
DROP INDEX public.sdl004_active_team_name;
CREATE OR REPLACE FUNCTION public.sdl_v5_team_settings(p_team uuid, p_name text, p_archive boolean, p_reason text, p_case uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE org uuid;
BEGIN
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team AND status='active' FOR UPDATE;
 IF org IS NULL OR p_archive IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid team change' USING ERRCODE='22023'; END IF;
 IF p_case IS NOT NULL AND sdl_rbac_v5.is_platform_admin() THEN
   UPDATE sdl_rbac_v5.verified_cases SET used_at=now() WHERE id=p_case AND scope_id=org AND target_id=p_team
   AND action='team_support' AND used_at IS NULL AND expires_at>now();
   IF NOT FOUND THEN RAISE EXCEPTION 'Verified case required' USING ERRCODE='42501'; END IF;
 ELSIF NOT sdl_rbac_v5.is_club_admin(org) AND (p_archive OR NOT sdl_rbac_v5.has_team_staff_role(p_team,'manager')) THEN
   RAISE EXCEPTION 'Team change denied' USING ERRCODE='42501'; END IF;
 UPDATE public.teams SET name=btrim(p_name),status=CASE WHEN p_archive THEN 'archived' ELSE 'active' END WHERE id=p_team;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN p_archive THEN 'team_archived' ELSE 'team_updated' END,org,p_team,p_case,p_reason);
END;
$function$;
