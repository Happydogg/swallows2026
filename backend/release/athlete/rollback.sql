-- Compatibility rollback. Run only under owner approval after writes are quiesced.
-- Keep authorization history and team jersey history. Fail if the old model cannot represent current data.
BEGIN;
SET LOCAL lock_timeout = '5s';
LOCK TABLE public.players, public.player_team_memberships IN SHARE ROW EXCLUSIVE MODE;
DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
   ('public.sdl_004_clubhouse_leaderboard(uuid)','1e28398afbc84cb0452f218fca9cb380'),
   ('public.sdl_004_clubhouse_roster(uuid)','b3a775666bfeff95ed62069c396a7cb2'),
   ('public.sdl_004_coach_roster()','b52f025414ac0ed2562de2a81d112ffd'),
   ('public.sdl_v5_approve_transfer(uuid,text,text,text)','8a427eb3b843e6ff5c56a3145ff2af65'),
   ('public.sdl_v5_authorized_roster(text,uuid,uuid,uuid,integer)','efe391d2bbb2beb9856acf6b4ee0c97b'),
   ('public.sdl_004_pilot_baseball_profile(uuid)','cd91313adcdf2a59a048675736a5b2fc'),
   ('public.sdl_004_pilot_approve_profile(uuid,boolean)','e9a76604bfb7fcf0c758afd84cb7f602'),
   ('public.sdl_v5_edit_profile(uuid,jsonb,jsonb,text,uuid)','e6e489bfd2ec238c2aebb64ecf5da2b6'),
   ('public.sdl_004_pilot_profile_approved(uuid)','9c237a4fc9593cea6903609fb65f6764')
    ) d(signature,body_md5)
    LEFT JOIN pg_catalog.pg_proc p ON p.oid = to_regprocedure(d.signature)
    WHERE md5(p.prosrc) IS DISTINCT FROM d.body_md5
  ) THEN
    RAISE EXCEPTION 'Reconcile later transfer or roster changes before rolling back SDL-004B';
  END IF;
  IF EXISTS (SELECT FROM public.players GROUP BY jersey::integer HAVING count(*) > 1)
    OR EXISTS (SELECT FROM public.player_team_memberships m JOIN public.players p ON p.id = m.player_id
      WHERE m.jersey IS NOT NULL AND m.jersey IS DISTINCT FROM p.jersey) THEN
    RAISE EXCEPTION 'Team jersey data cannot be represented by the legacy model';
  END IF;
END $$;

CREATE UNIQUE INDEX players_jersey_normalized_key ON public.players ((jersey::integer));
DROP TRIGGER sdl_invalidate_team_jersey_approval ON public.player_team_memberships;
DROP TRIGGER sdl_seed_team_jersey ON public.player_team_memberships;
DROP TRIGGER sdl_sync_legacy_jersey ON public.players;

DROP INDEX public.ptm_team_jersey_normalized_key;
ALTER TABLE public.player_team_memberships DROP CONSTRAINT ptm_open_active_jersey;
-- Retain the jersey column and format check, identity guard, and athlete/club uniqueness.

-- Disable new entrypoints and close pending requests without deleting authorization history.
REVOKE EXECUTE ON FUNCTION
  public.sdl_v5_request_additional_club(uuid,uuid,uuid,text),
  public.sdl_v5_review_additional_club(uuid), public.sdl_v5_revoke_additional_club(uuid),
  public.sdl_v5_approve_additional_club(uuid,text,text), public.sdl_v5_set_team_jersey(uuid,uuid,text,text,text)
FROM authenticated;
UPDATE sdl_rbac_v5.additional_club_requests SET status = 'revoked', preferred_name = NULL WHERE status = 'pending';

-- BEGIN PREVIOUS DEFINITIONS
CREATE OR REPLACE FUNCTION public.sdl_004_clubhouse_leaderboard(p_team_id uuid)
 RETURNS TABLE(id uuid, player_id uuid, team_id uuid, team_name text, metric text, preferred_name text, jersey text, value numeric, unit text, rank integer, recorded_at text, protocol_id text, protocol_label text, distance_m numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_clubhouse_member(p_team_id) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN QUERY WITH eligible AS(
 SELECT DISTINCT a.id,a.player_id,a.athlete_id,t.id AS team_id,t.name AS team_name,a.metric,p.preferred_name,p.jersey,a.value,a.recorded_at,a.approved_at,proto.id AS protocol_id,proto.label AS protocol_label,proto.unit,proto.distance_m
 FROM public.sdl_official_statistics a JOIN public.sdl_measurement_protocols proto ON proto.id=a.protocol_id AND proto.metric=a.metric AND proto.active
 JOIN public.players p ON p.id=a.player_id AND p.athlete_id=a.athlete_id AND p.organization_id=a.organization_id
 JOIN public.sdl_club_enrollments e ON e.id=a.enrollment_id AND e.generation=a.enrollment_generation AND e.id=public.sdl_004_statistics_enrollment(p.id)
 JOIN public.sdl_statistic_consents c ON c.id=public.sdl_004_statistics_consent(e.id)
 JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=p.organization_id JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=p.organization_id
 WHERE t.id=p_team_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE AND a.invalidated_at IS NULL AND sdl_rbac_v5.current_measurement_session(a.session_id) AND c.share_roster AND public.sdl_004_pilot_profile_approved(p.id) AND (c.policy_version<>'baseball-sessions-v5' OR EXISTS(SELECT 1 FROM sdl_rbac_v5.shared_protocols cat WHERE cat.protocol_id=proto.id AND cat.notice=c.policy_version)) AND a.metric=ANY(c.metrics) AND a.source_hash=public.sdl_004_statistics_source_hash(a.session_id)
 ), latest AS(SELECT DISTINCT ON(x.athlete_id,x.protocol_id) x.* FROM eligible x ORDER BY x.athlete_id,x.protocol_id,x.recorded_at DESC,x.approved_at DESC,x.id),
 ranked AS(SELECT x.*,row_number()OVER(PARTITION BY x.protocol_id ORDER BY CASE WHEN x.metric='sprint_time' THEN x.value ELSE -x.value END,x.athlete_id)::integer AS place FROM latest x)
 SELECT x.id,x.player_id,x.team_id,x.team_name,x.metric,x.preferred_name,x.jersey,x.value,x.unit,x.place,x.recorded_at::text,x.protocol_id,x.protocol_label,x.distance_m FROM ranked x WHERE x.place<=3 ORDER BY x.protocol_id,x.place;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_clubhouse_roster(p_team_id uuid)
 RETURNS TABLE(id uuid, team_id uuid, team_name text, preferred_name text, jersey text, "position" text, throws text, bats text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_clubhouse_member(p_team_id) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT DISTINCT p.id,t.id,t.name,p.preferred_name,p.jersey,p.position,p.throws,p.bats
 FROM public.teams t JOIN public.player_team_memberships pm ON pm.team_id=t.id AND pm.organization_id=t.organization_id
 JOIN public.players p ON p.id=pm.player_id AND p.organization_id=t.organization_id
 JOIN public.sdl_statistic_consents c ON c.id=public.sdl_004_statistics_consent(public.sdl_004_statistics_enrollment(p.id))
 WHERE t.id=p_team_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE AND c.share_roster AND public.sdl_004_pilot_profile_approved(p.id)
 ORDER BY p.preferred_name,p.id LIMIT 100;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_coach_roster()
 RETURNS TABLE(id uuid, team_id uuid, team_name text, jersey text, preferred_name text, name text, "position" text, throws text, bats text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT p.id,t.id,t.name::text,p.jersey::text,
  coalesce(nullif(p.preferred_name,''),nullif(p.name,''),'Player')::text,
  coalesce(nullif(p.preferred_name,''),nullif(p.name,''),'Player')::text,
  p.position::text,p.throws::text,p.bats::text
 FROM public.player_team_memberships pm
 JOIN public.players p ON p.id=pm.player_id AND p.organization_id=pm.organization_id
 JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=pm.organization_id
 WHERE sdl_rbac_v5.active_actor() AND sdl_rbac_v5.has_team_staff_role(t.id,'coach')
 AND sdl_rbac_v5.has_player_role(p.id,'coach')
 AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_approve_transfer(p_request uuid, p_as text, p_jersey text, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r sdl_rbac_v5.transfers;src uuid;dst uuid;p public.players;new_player uuid;
BEGIN
 SELECT * INTO r FROM sdl_rbac_v5.transfers WHERE id=p_request FOR UPDATE;
 IF r.id IS NULL OR NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Transfer denied' USING ERRCODE='42501'; END IF;
 SELECT organization_id INTO src FROM public.teams WHERE id=r.source_team AND status='active';
 SELECT organization_id INTO dst FROM public.teams WHERE id=r.destination_team AND status='active';
 PERFORM 1 FROM public.organizations WHERE id IN(src,dst) ORDER BY id FOR UPDATE;
 SELECT * INTO p FROM public.players WHERE id=r.player_id AND organization_id=src FOR UPDATE;
 IF src IS NULL OR dst IS NULL OR p.id IS NULL OR r.completed_at IS NOT NULL OR r.expires_at<=now()
 OR NOT EXISTS(SELECT 1 FROM public.sdl_club_enrollments e WHERE e.id=public.sdl_004_statistics_enrollment(p.id) AND e.id=r.enrollment AND e.generation=r.generation)
 OR NOT EXISTS(SELECT 1 FROM public.player_team_memberships pm WHERE pm.id=r.source_membership AND pm.status='active' AND pm.end_date IS NULL)
 THEN RAISE EXCEPTION 'Transfer changed' USING ERRCODE='PT409'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.organization_memberships om JOIN public.profiles pr ON pr.id=om.user_id AND pr.status='active'
   JOIN public.organizations o ON o.id=om.organization_id AND o.status='active'
   WHERE om.user_id=r.requested_by AND om.organization_id=src AND om.status='active' AND
   (om.role='admin' OR (src=dst AND om.role='staff' AND EXISTS(SELECT 1 FROM public.team_memberships
   WHERE team_id=r.source_team AND user_id=r.requested_by AND role='manager' AND status='active'))))
 THEN RAISE EXCEPTION 'Source approval expired' USING ERRCODE='PT409'; END IF;
 IF p_as='guardian' AND src<>dst AND sdl_rbac_v5.has_player_role(p.id,'guardian') THEN
   UPDATE sdl_rbac_v5.transfers SET guardian=auth.uid() WHERE id=r.id;
 ELSIF p_as='destination' AND sdl_rbac_v5.team_role_gate(r.destination_team,'manage_roster')
 AND (src=dst OR sdl_rbac_v5.is_club_admin(dst)) THEN
   UPDATE sdl_rbac_v5.transfers SET destination_approver=auth.uid() WHERE id=r.id;
 ELSE RAISE EXCEPTION 'Transfer approval denied' USING ERRCODE='42501'; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
 VALUES(auth.uid(),'transfer_'||p_as||'_approved',CASE WHEN p_as='destination' THEN dst ELSE src END,
 CASE WHEN p_as='destination' THEN r.destination_team ELSE r.source_team END,r.id,p_reason);
 SELECT * INTO r FROM sdl_rbac_v5.transfers WHERE id=r.id;
 IF src=dst THEN
   new_player:=p.id;
   UPDATE public.player_team_memberships SET status='inactive',end_date=CURRENT_DATE WHERE id=r.source_membership;
 ELSE
   -- The destination administrator must perform final registration so another
   -- role cannot choose or change destination registration details.
   IF p_as<>'destination' OR r.guardian IS NULL THEN RETURN false; END IF;
   IF NOT public.sdl_004_guardian_athlete(r.guardian,p.athlete_id) THEN RAISE EXCEPTION 'Guardian approval expired' USING ERRCODE='PT409'; END IF;
   IF p_jersey IS NULL OR p_jersey !~ '^[0-9]{1,2}$' OR EXISTS(SELECT 1 FROM public.players WHERE organization_id=dst AND athlete_id=p.athlete_id)
   THEN RAISE EXCEPTION 'Destination registration requires review' USING ERRCODE='PT409'; END IF;
   INSERT INTO public.players(athlete_id,organization_id,preferred_name,jersey) VALUES(p.athlete_id,dst,p.preferred_name,p_jersey) RETURNING id INTO new_player;
   INSERT INTO public.sdl_club_enrollments(athlete_id,organization_id) VALUES(p.athlete_id,dst);
   UPDATE public.player_team_memberships SET status='inactive',end_date=greatest(start_date,CURRENT_DATE)
   WHERE player_id=p.id AND organization_id=src AND end_date IS NULL;
   UPDATE public.sdl_club_enrollments SET status='ended',ended_at=now() WHERE id=r.enrollment;
 END IF;
 INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status)
 VALUES(new_player,r.destination_team,dst,CURRENT_DATE,'active');
 UPDATE sdl_rbac_v5.transfers SET completed_at=now() WHERE id=r.id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,player_id,target_id,reason)
 VALUES(auth.uid(),'transfer_completed',dst,r.destination_team,new_player,r.id,p_reason);
 RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_authorized_roster(p_role text, p_organization uuid DEFAULT NULL::uuid, p_team uuid DEFAULT NULL::uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb;
BEGIN
 IF NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Active session required' USING ERRCODE='42501'; END IF;
 IF p_role IS NULL OR p_role NOT IN ('platform_admin','club_admin','manager','coach','guardian') OR p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 200 THEN
  RAISE EXCEPTION 'Invalid roster parameters' USING ERRCODE='22023'; END IF;
 IF p_role IN ('manager','coach') AND p_team IS NULL THEN RAISE EXCEPTION 'Team scope required' USING ERRCODE='22023'; END IF;
 IF p_role IN ('club_admin','platform_admin') AND p_organization IS NULL THEN RAISE EXCEPTION 'Organization scope required' USING ERRCODE='22023'; END IF;
 IF p_role='platform_admin' AND NOT sdl_rbac_v5.platform_allowed('view') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_role='guardian' AND NOT EXISTS(SELECT 1 FROM public.athlete_guardians g WHERE g.user_id=auth.uid() AND g.status='verified') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_organization IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.discovery_org_roles() x WHERE x.organization_id=p_organization AND x.scope_role=p_role) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_team IS NOT NULL AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.discovery_team_roles() x WHERE x.team_id=p_team AND x.scope_role=p_role AND (p_organization IS NULL OR x.organization_id=p_organization)) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 WITH scoped_teams AS MATERIALIZED (
  SELECT x.organization_id,x.team_id FROM sdl_rbac_v5.discovery_team_roles() x WHERE x.scope_role=p_role
 ), candidates AS (
  SELECT p.id,p.preferred_name,p.jersey,p.position,p.throws,p.bats,p.organization_id,
  ARRAY(SELECT DISTINCT pm.team_id FROM public.player_team_memberships pm JOIN scoped_teams st ON st.team_id=pm.team_id AND st.organization_id=pm.organization_id
   WHERE pm.player_id=p.id AND pm.organization_id=p.organization_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE
   AND (p_team IS NULL OR pm.team_id=p_team)
   AND (p_role<>'guardian' OR EXISTS(SELECT 1 FROM public.sdl_club_enrollments e WHERE e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now())) ORDER BY pm.team_id) AS team_ids
  FROM public.players p
  WHERE (p_after IS NULL OR p.id>p_after) AND (p_organization IS NULL OR p.organization_id=p_organization)
  AND CASE WHEN p_role='guardian' THEN sdl_rbac_v5.has_player_role(p.id,'guardian')
   ELSE EXISTS(SELECT 1 FROM public.sdl_club_enrollments e WHERE e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now())
   AND CASE WHEN p_role='platform_admin' THEN sdl_rbac_v5.platform_allowed('view') ELSE sdl_rbac_v5.has_player_role(p.id,p_role) END
  END
 ), page AS MATERIALIZED (
  SELECT * FROM candidates WHERE (p_team IS NULL OR p_team=ANY(team_ids)) ORDER BY id LIMIT p_limit+1
 ), visible AS MATERIALIZED (SELECT * FROM page ORDER BY id LIMIT p_limit)
 SELECT jsonb_build_object('version',1,'role',p_role,'rows',coalesce((SELECT jsonb_agg(
  jsonb_build_object('id',v.id,'preferred_name',v.preferred_name,'jersey',v.jersey,'position',v.position,'throws',v.throws,'bats',v.bats,
   'organization_id',v.organization_id,'team_ids',v.team_ids,'scope_actions',jsonb_build_object(
    'read_private_statistics',true,
    'enter_official_statistics',p_role IN ('club_admin','manager','coach'),
    'correct_official_statistics',p_role IN ('club_admin','manager','coach'),
    'review_parent_statistics',p_role='coach',
    'issue_guardian_invitation',p_role IN ('club_admin','manager')
   )) ORDER BY v.id) FROM visible v),'[]'::jsonb),
  'next_after',CASE WHEN (SELECT count(*) FROM page)>p_limit THEN (SELECT id FROM visible ORDER BY id DESC LIMIT 1) ELSE NULL END) INTO result;
 IF p_role='platform_admin' THEN INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,reason) VALUES(auth.uid(),'authorized_roster_view',p_organization,p_team,'Platform current roster discovery'); END IF;
 RETURN result;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_profile_approved(p_player uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT coalesce((SELECT ev.action='baseball_profile_approved' AND ev.details->>'enrollment_generation'=e.generation::text
 FROM public.players p JOIN public.sdl_club_enrollments e ON e.id=public.sdl_004_statistics_enrollment(p.id)
 JOIN LATERAL(SELECT * FROM public.sdl_pilot_events WHERE target=p.id AND action IN('baseball_profile_approved','baseball_profile_revoked','baseball_profile_changed') ORDER BY event_order DESC LIMIT 1)ev ON true
 WHERE p.id=p_player),false);
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_baseball_profile(p_player uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_pilot_can_measure(p_player)THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501';END IF;
 RETURN(SELECT jsonb_build_object('player_id',id,'preferred_name',preferred_name,'jersey',jersey,'position',position,'throws',throws,'bats',bats,'approved',public.sdl_004_pilot_profile_approved(id))FROM public.players WHERE id=p_player);
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_approve_profile(p_player uuid, p_approved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players%ROWTYPE;e public.sdl_club_enrollments%ROWTYPE;BEGIN
 SELECT * INTO p FROM public.players WHERE id=p_player FOR UPDATE;
 IF NOT public.sdl_004_session_active() OR NOT public.sdl_004_coach_for((SELECT auth.uid()),p_player)THEN RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501';END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p_player)FOR SHARE;
 IF e.id IS NULL OR p_approved IS NULL THEN RAISE EXCEPTION 'Active enrollment and explicit approval required' USING ERRCODE='22023';END IF;
 PERFORM public.sdl_004_pilot_audit(p.id,p.organization_id,CASE WHEN p_approved THEN 'baseball_profile_approved' ELSE 'baseball_profile_revoked' END,p.id,
 jsonb_build_object('enrollment_generation',e.generation,'profile',jsonb_build_object('preferred_name',p.preferred_name,'jersey',p.jersey,'position',p.position,'throws',p.throws,'bats',p.bats)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_edit_profile(p_player uuid, p_fields jsonb, p_expected jsonb, p_reason text, p_case uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players;old_fields jsonb;k text;v text;registration boolean;eid bigint;
BEGIN
 SELECT * INTO p FROM public.players WHERE id=p_player FOR UPDATE;
 IF p.id IS NULL OR NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF jsonb_typeof(p_fields) IS DISTINCT FROM 'object' OR p_fields='{}' OR jsonb_typeof(p_expected) IS DISTINCT FROM 'object'
 OR pg_column_size(p_fields)>2048 OR pg_column_size(p_expected)>2048 THEN RAISE EXCEPTION 'Invalid update' USING ERRCODE='22023'; END IF;
 registration:=p_fields ?| ARRAY['given_names','last_name','dob','hkll_reg_no'];
 IF p_case IS NOT NULL THEN
   IF NOT sdl_rbac_v5.is_platform_admin() THEN RAISE EXCEPTION 'Case denied' USING ERRCODE='42501'; END IF;
   UPDATE sdl_rbac_v5.verified_cases SET used_at=now() WHERE id=p_case AND action='private_correction' AND target_id=p.id
   AND scope_id=p.organization_id AND used_at IS NULL AND expires_at>now();
   IF NOT FOUND THEN RAISE EXCEPTION 'Verified case required' USING ERRCODE='42501'; END IF;
 ELSIF registration THEN
   IF NOT (sdl_rbac_v5.has_player_role(p.id,'club_admin') OR EXISTS(SELECT 1 FROM public.player_team_memberships pm
   WHERE pm.player_id=p.id AND pm.organization_id=p.organization_id AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL
   AND public.sdl_004_statistics_enrollment(p.id) IS NOT NULL AND sdl_rbac_v5.has_team_staff_role(pm.team_id,'manager')
   AND public.sdl_004_pilot_permission(p.organization_id,pm.team_id,'registration_contacts'))) THEN
   RAISE EXCEPTION 'Registration authority required' USING ERRCODE='42501'; END IF;
 ELSIF NOT public.sdl_004_pilot_can_measure(p.id) THEN RAISE EXCEPTION 'Baseball profile access denied' USING ERRCODE='42501'; END IF;
 old_fields:='{}';
 FOR k IN SELECT jsonb_object_keys(p_fields) LOOP
  v:=p_fields->>k;
  IF NOT (k=ANY(CASE WHEN registration THEN ARRAY['given_names','last_name','dob','hkll_reg_no']
       ELSE ARRAY['preferred_name','jersey','position','throws','bats'] END))
  OR jsonb_typeof(p_fields->k)<>'string' OR length(btrim(v)) NOT BETWEEN 1 AND 120 OR v ~ '[[:cntrl:]]'
  OR (k='jersey' AND v !~ '^[0-9]{1,2}$') OR (k IN ('throws','bats') AND v NOT IN ('L','R','S','B'))
  OR (k='dob' AND (v !~ '^\d{4}-\d{2}-\d{2}$' OR v::date>CURRENT_DATE OR v::date<'1900-01-01')) THEN
    RAISE EXCEPTION 'Invalid profile field' USING ERRCODE='22023'; END IF;
  old_fields:=old_fields||jsonb_build_object(k,to_jsonb(p)->k);
 END LOOP;
 IF old_fields<>p_expected THEN RAISE EXCEPTION 'Profile changed' USING ERRCODE='PT409'; END IF;
 UPDATE public.players SET preferred_name=coalesce(p_fields->>'preferred_name',preferred_name),jersey=coalesce(p_fields->>'jersey',jersey),
 position=coalesce(p_fields->>'position',position),throws=coalesce(p_fields->>'throws',throws),bats=coalesce(p_fields->>'bats',bats),
 given_names=coalesce(p_fields->>'given_names',given_names),last_name=coalesce(p_fields->>'last_name',last_name),
 dob=coalesce((p_fields->>'dob')::date,dob),hkll_reg_no=coalesce(p_fields->>'hkll_reg_no',hkll_reg_no) WHERE id=p.id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN registration THEN 'registration_changed' ELSE 'baseball_profile_changed' END,p.organization_id,p.id,p_case,p_reason) RETURNING id INTO eid;
 -- Only baseball fields have an additional historical copy. Keep legal identity out of ordinary audit projections.
 IF NOT registration THEN INSERT INTO sdl_rbac_v5.profile_revisions VALUES(eid,old_fields,p_fields); END IF;
END;
$function$;
-- END PREVIOUS DEFINITIONS
COMMIT;
