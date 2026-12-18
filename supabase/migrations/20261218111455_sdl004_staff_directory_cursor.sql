-- UUIDs have ordering but no built-in max aggregate on PG17.
-- Read the final returned id, never the extra look-ahead row.
CREATE OR REPLACE FUNCTION public.sdl_v5_staff_directory(p_org uuid, p_team uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50, p_cursor uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
  v_actor uuid := auth.uid();
  v_club_admin boolean;
  v_teams jsonb;
  v_members jsonb;
  v_next uuid;
  v_count integer;
  v_team_count integer;
BEGIN
  IF v_actor IS NULL OR p_org IS NULL OR p_limit IS NULL OR p_limit < 1 OR p_limit > 50
     OR NOT sdl_rbac_v5.active_actor() THEN
    RAISE EXCEPTION 'Directory access denied' USING ERRCODE='42501';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.organizations o
                 WHERE o.id=p_org AND o.status='active') THEN
    RAISE EXCEPTION 'Directory access denied' USING ERRCODE='42501';
  END IF;
  v_club_admin := sdl_rbac_v5.is_club_admin(p_org);
  IF NOT v_club_admin AND (p_team IS NULL OR
       NOT sdl_rbac_v5.has_team_staff_role(p_team,'manager')) THEN
    RAISE EXCEPTION 'Directory access denied' USING ERRCODE='42501';
  END IF;
  IF p_team IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM public.teams t WHERE t.id=p_team
        AND t.organization_id=p_org AND t.status='active'
    ) THEN
    RAISE EXCEPTION 'Directory access denied' USING ERRCODE='42501';
  END IF;

  SELECT count(*) INTO v_team_count FROM public.teams t
  WHERE t.organization_id=p_org AND t.status='active'
    AND (p_team IS NULL OR t.id=p_team);
  IF v_team_count > 20 THEN
    RAISE EXCEPTION 'Select one team to narrow directory' USING ERRCODE='22023';
  END IF;
  SELECT coalesce(jsonb_agg(jsonb_build_object('id',s.id,'name',s.name) ORDER BY s.id),'[]'::jsonb)
  INTO v_teams FROM (
    SELECT t.id,t.name FROM public.teams t
    WHERE t.organization_id=p_org AND t.status='active'
      AND (p_team IS NULL OR t.id=p_team)
  ) s;

  WITH candidate AS (
    SELECT DISTINCT pr.id, coalesce(nullif(btrim(pr.display_name),''),'Staff member') AS name
    FROM public.organization_memberships om
    JOIN public.profiles pr ON pr.id=om.user_id AND pr.status='active'
    WHERE om.organization_id=p_org AND om.status='active'
      AND om.role IN ('staff','admin') AND pr.id<>v_actor
      AND (p_cursor IS NULL OR pr.id>p_cursor)
      AND (v_club_admin OR EXISTS (
        SELECT 1 FROM public.team_memberships m
        WHERE m.user_id=pr.id AND m.team_id=p_team
          AND m.role IN ('coach','manager')
      ))
    ORDER BY pr.id LIMIT p_limit+1
  ), page AS (
    SELECT * FROM candidate ORDER BY id LIMIT p_limit
  ), entries AS (
    SELECT p.id,p.name,
      (SELECT coalesce(jsonb_agg(jsonb_build_object(
        'team_id',t.id,'role',r.role,
        'state',CASE WHEN m.status='active' THEN 'assigned'
                     WHEN m.user_id IS NOT NULL THEN 'unavailable'
                     ELSE 'unassigned' END,
        'allowed_action',CASE
          WHEN NOT sdl_rbac_v5.team_role_gate(t.id,'assign_'||r.role) THEN 'none'
          WHEN m.status='active' THEN 'revoke'
          WHEN m.user_id IS NOT NULL THEN 'none'
          ELSE 'grant' END
        ) ORDER BY t.id,r.role),'[]'::jsonb)
       FROM public.teams t
       CROSS JOIN (VALUES ('coach'),('manager')) r(role)
       LEFT JOIN public.team_memberships m ON m.team_id=t.id
            AND m.user_id=p.id AND m.role=r.role
       WHERE t.organization_id=p_org AND t.status='active'
          AND (p_team IS NULL OR t.id=p_team)
      ) assignments
    FROM page p
  )
  SELECT coalesce(jsonb_agg(jsonb_build_object(
      'id',e.id,'name',e.name,'assignments',e.assignments) ORDER BY e.id),'[]'::jsonb)
  INTO v_members FROM entries e;

  WITH candidate AS (
    SELECT DISTINCT pr.id
    FROM public.organization_memberships om
    JOIN public.profiles pr ON pr.id=om.user_id AND pr.status='active'
    WHERE om.organization_id=p_org AND om.status='active'
      AND om.role IN ('staff','admin') AND pr.id<>v_actor
      AND (p_cursor IS NULL OR pr.id>p_cursor)
      AND (v_club_admin OR EXISTS (
        SELECT 1 FROM public.team_memberships m
        WHERE m.user_id=pr.id AND m.team_id=p_team AND m.role IN ('coach','manager')
      ))
    ORDER BY pr.id LIMIT p_limit+1
  )
  SELECT count(*),(array_agg(id ORDER BY rn))[p_limit]
  INTO v_count,v_next
  FROM (SELECT id,row_number() OVER (ORDER BY id) rn FROM candidate) x;

  RETURN jsonb_build_object(
    'schema_version',1,'organization_id',p_org,
    'teams',v_teams,'members',v_members,
    'next_cursor',CASE WHEN v_count>p_limit THEN v_next ELSE NULL END,
    'read_at',transaction_timestamp(),
    'scope','staff_roles_only'
  );
END;
$function$;
