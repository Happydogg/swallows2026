BEGIN;
SET LOCAL lock_timeout='5s';

LOCK TABLE public.players, public.player_team_memberships IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
    ('public.sdl_004_clubhouse_roster(uuid)','b3a775666bfeff95ed62069c396a7cb2'),
    ('public.sdl_004_clubhouse_leaderboard(uuid)','1e28398afbc84cb0452f218fca9cb380'),
    ('public.sdl_004_coach_roster()','b52f025414ac0ed2562de2a81d112ffd'),
    ('public.sdl_v5_authorized_roster(text,uuid,uuid,uuid,integer)','efe391d2bbb2beb9856acf6b4ee0c97b'),
    ('public.sdl_v5_approve_transfer(uuid,text,text,text)','8a427eb3b843e6ff5c56a3145ff2af65'),
    ('public.sdl_v5_edit_profile(uuid,jsonb,jsonb,text,uuid)','e6e489bfd2ec238c2aebb64ecf5da2b6'),
    ('public.sdl_004_pilot_profile_approved(uuid)','9c237a4fc9593cea6903609fb65f6764'),
    ('public.sdl_004_pilot_baseball_profile(uuid)','cd91313adcdf2a59a048675736a5b2fc'),
    ('public.sdl_004_pilot_approve_profile(uuid,boolean)','e9a76604bfb7fcf0c758afd84cb7f602'),
    ('public.sdl_004_pilot_team_baseball_profile(uuid,uuid)','a46374132e46241975dff2b1625dcb6e'),
    ('public.sdl_004_pilot_profile_changed()','fae6d9adb62b46e9e2fe15da488ae0ea'),
    ('public.sdl_v5_clubhouse_sessions(uuid,uuid,integer)','afb57fad9c1e2e65a11625d14e7f62f6')
    ) reviewed(signature,body_md5)
    LEFT JOIN pg_catalog.pg_proc p ON p.oid=to_regprocedure(reviewed.signature)
    WHERE md5(p.prosrc) IS DISTINCT FROM reviewed.body_md5
  ) THEN
    RAISE EXCEPTION 'Reconcile profile, roster and transfer definitions before applying split approval';
  END IF;
END $$;

ALTER TABLE public.player_team_memberships ADD COLUMN position text;
UPDATE public.player_team_memberships m SET position=p.position
FROM public.players p WHERE p.id=m.player_id AND p.organization_id=m.organization_id
  AND m.status='active' AND m.end_date IS NULL;

CREATE TABLE sdl_rbac_v5.club_profile_reviews (
  player_id uuid PRIMARY KEY REFERENCES public.players(id) ON DELETE CASCADE,
  enrollment_generation uuid NOT NULL,
  snapshot jsonb NOT NULL,
  approved boolean NOT NULL,
  legacy_event_order bigint
);
CREATE TABLE sdl_rbac_v5.team_profile_reviews (
  assignment_id uuid PRIMARY KEY REFERENCES public.player_team_memberships(id) ON DELETE CASCADE,
  enrollment_generation uuid NOT NULL,
  snapshot jsonb NOT NULL,
  approved boolean NOT NULL,
  legacy_event_order bigint
);
ALTER TABLE sdl_rbac_v5.club_profile_reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.team_profile_reviews ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE sdl_rbac_v5.club_profile_reviews, sdl_rbac_v5.team_profile_reviews
FROM PUBLIC,anon,authenticated,service_role;

-- Preserve the scope already authorized by the latest valid legacy review.
-- Keep its event reference and audit time. No new approval event is created.
INSERT INTO sdl_rbac_v5.club_profile_reviews(player_id,enrollment_generation,snapshot,approved,legacy_event_order)
SELECT p.id,e.generation,jsonb_build_object('preferred_name',p.preferred_name,'throws',p.throws,'bats',p.bats),
       true,ev.event_order
FROM public.players p JOIN public.sdl_club_enrollments e ON e.id=public.sdl_004_statistics_enrollment(p.id)
JOIN LATERAL (
  SELECT event_order,action,details FROM public.sdl_pilot_events
  WHERE target=p.id AND action IN ('baseball_profile_approved','baseball_profile_revoked','baseball_profile_changed')
  ORDER BY event_order DESC LIMIT 1
) ev ON true
WHERE ev.action='baseball_profile_approved' AND public.sdl_004_pilot_profile_approved(p.id)
  AND ev.details->'profile'->'preferred_name'=to_jsonb(p.preferred_name)
  AND ev.details->'profile'->>'throws' IS NOT DISTINCT FROM p.throws
  AND ev.details->'profile'->>'bats' IS NOT DISTINCT FROM p.bats;

INSERT INTO sdl_rbac_v5.team_profile_reviews(assignment_id,enrollment_generation,snapshot,approved,legacy_event_order)
SELECT m.id,c.enrollment_generation,jsonb_build_object('assignment_id',m.id,'jersey',m.jersey,'position',m.position),true,c.legacy_event_order
FROM sdl_rbac_v5.club_profile_reviews c JOIN public.player_team_memberships m ON m.player_id=c.player_id
JOIN public.teams t ON t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active'
JOIN public.sdl_pilot_events ev ON ev.target=c.player_id AND ev.event_order=c.legacy_event_order
WHERE m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE
  AND ev.details->'profile'->>'jersey'=m.jersey
  AND ev.details->'profile'->>'position' IS NOT DISTINCT FROM m.position;

CREATE FUNCTION sdl_rbac_v5.club_profile_snapshot(p_player uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('preferred_name',p.preferred_name,'throws',p.throws,'bats',p.bats)
  FROM public.players p WHERE p.id=p_player;
$$;

CREATE FUNCTION sdl_rbac_v5.team_profile_snapshot(p_assignment uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT jsonb_build_object('assignment_id',m.id,'jersey',m.jersey,'position',m.position)
  FROM public.player_team_memberships m WHERE m.id=p_assignment;
$$;

CREATE FUNCTION sdl_rbac_v5.team_profile_approved(p_assignment uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (
    SELECT FROM sdl_rbac_v5.team_profile_reviews r
    JOIN public.player_team_memberships m ON m.id=r.assignment_id
    JOIN public.teams t ON t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active'
    JOIN public.sdl_club_enrollments e ON e.id=public.sdl_004_statistics_enrollment(m.player_id)
    WHERE r.assignment_id=p_assignment AND r.approved AND r.enrollment_generation=e.generation
      AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE
      AND r.snapshot=sdl_rbac_v5.team_profile_snapshot(m.id)
  );
$$;

CREATE FUNCTION sdl_rbac_v5.seed_team_position() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.position IS NULL THEN
    SELECT p.position INTO NEW.position FROM public.players p
    WHERE p.id=NEW.player_id AND p.organization_id=NEW.organization_id;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_seed_team_position BEFORE INSERT ON public.player_team_memberships
  FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.seed_team_position();

DROP TRIGGER sdl_invalidate_team_jersey_approval ON public.player_team_memberships;
CREATE FUNCTION sdl_rbac_v5.invalidate_team_profile_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF ROW(OLD.id,OLD.player_id,OLD.team_id,OLD.organization_id,OLD.status,OLD.end_date,OLD.start_date,OLD.jersey,OLD.position)
     IS DISTINCT FROM ROW(NEW.id,NEW.player_id,NEW.team_id,NEW.organization_id,NEW.status,NEW.end_date,NEW.start_date,NEW.jersey,NEW.position) THEN
    UPDATE sdl_rbac_v5.team_profile_reviews SET approved=false WHERE assignment_id=OLD.id AND approved;
    IF FOUND THEN
      PERFORM public.sdl_004_pilot_audit(NEW.player_id,NEW.organization_id,'baseball_team_profile_changed',
        NEW.player_id,jsonb_build_object('team_id',NEW.team_id,'assignment_id',NEW.id));
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_invalidate_team_profile_review
  AFTER UPDATE OF id,player_id,team_id,organization_id,status,end_date,start_date,jersey,position
  ON public.player_team_memberships FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.invalidate_team_profile_review();

-- Retain the existing trigger and narrow its approval invalidation to club-level fields.
CREATE OR REPLACE FUNCTION public.sdl_004_pilot_profile_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF ROW(OLD.id,OLD.athlete_id,OLD.organization_id,OLD.preferred_name,OLD.throws,OLD.bats)
     IS DISTINCT FROM ROW(NEW.id,NEW.athlete_id,NEW.organization_id,NEW.preferred_name,NEW.throws,NEW.bats) THEN
    UPDATE sdl_rbac_v5.club_profile_reviews SET approved=false WHERE player_id=OLD.id AND approved;
    PERFORM public.sdl_004_pilot_audit(NEW.id,NEW.organization_id,'baseball_club_profile_changed',NEW.id,'{}');
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_profile_approved(p_player uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
  SELECT EXISTS (
    SELECT FROM sdl_rbac_v5.club_profile_reviews r
    JOIN public.sdl_club_enrollments e ON e.id=public.sdl_004_statistics_enrollment(r.player_id)
    WHERE r.player_id=p_player AND r.approved AND r.enrollment_generation=e.generation
      AND r.snapshot=sdl_rbac_v5.club_profile_snapshot(p_player)
  );
$$;

CREATE FUNCTION public.sdl_v5_review_club_profile(p_player uuid,p_approved boolean,p_expected jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE club uuid; generation uuid; snapshot jsonb;
BEGIN
  SELECT organization_id INTO club FROM public.players WHERE id=p_player FOR UPDATE;
  IF NOT public.sdl_004_session_active() OR NOT public.sdl_004_coach_for(auth.uid(),p_player) THEN
    RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501';
  END IF;
  SELECT e.generation INTO generation FROM public.sdl_club_enrollments e
    WHERE e.id=public.sdl_004_statistics_enrollment(p_player) FOR SHARE;
  IF generation IS NULL OR p_approved IS NULL THEN
    RAISE EXCEPTION 'Active enrollment and explicit approval required' USING ERRCODE='22023';
  END IF;
  snapshot:=sdl_rbac_v5.club_profile_snapshot(p_player);
  IF p_approved AND p_expected IS DISTINCT FROM snapshot THEN
    RAISE EXCEPTION 'Club profile changed; refresh before approval' USING ERRCODE='PT409';
  END IF;
  INSERT INTO sdl_rbac_v5.club_profile_reviews(player_id,enrollment_generation,snapshot,approved)
  VALUES(p_player,generation,snapshot,p_approved)
  ON CONFLICT(player_id) DO UPDATE SET enrollment_generation=EXCLUDED.enrollment_generation,
    snapshot=EXCLUDED.snapshot,approved=EXCLUDED.approved,legacy_event_order=NULL;
  PERFORM public.sdl_004_pilot_audit(p_player,club,
    CASE WHEN p_approved THEN 'baseball_club_profile_approved' ELSE 'baseball_club_profile_revoked' END,
    p_player,jsonb_build_object('profile',snapshot,'enrollment_generation',generation));
END $$;

CREATE FUNCTION public.sdl_v5_review_team_profile(p_player uuid,p_team uuid,p_approved boolean,p_expected jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE assignment public.player_team_memberships; generation uuid; snapshot jsonb;
BEGIN
  PERFORM sdl_rbac_v5.lock_performance_team(p_player,p_team);
  IF NOT sdl_rbac_v5.performance_team_access(p_player,p_team,'coach') THEN
    RAISE EXCEPTION 'Assigned team coach required' USING ERRCODE='42501';
  END IF;
  SELECT * INTO STRICT assignment FROM public.player_team_memberships
  WHERE player_id=p_player AND team_id=p_team AND status='active' AND end_date IS NULL AND start_date<=CURRENT_DATE;
  SELECT e.generation INTO generation FROM public.sdl_club_enrollments e
  WHERE e.id=public.sdl_004_statistics_enrollment(p_player) FOR SHARE;
  IF generation IS NULL OR p_approved IS NULL THEN
    RAISE EXCEPTION 'Active enrollment and explicit approval required' USING ERRCODE='22023';
  END IF;
  snapshot:=sdl_rbac_v5.team_profile_snapshot(assignment.id);
  IF p_approved AND p_expected IS DISTINCT FROM snapshot THEN
    RAISE EXCEPTION 'Team profile changed; refresh before approval' USING ERRCODE='PT409';
  END IF;
  INSERT INTO sdl_rbac_v5.team_profile_reviews(assignment_id,enrollment_generation,snapshot,approved)
  VALUES(assignment.id,generation,snapshot,p_approved)
  ON CONFLICT(assignment_id) DO UPDATE SET enrollment_generation=EXCLUDED.enrollment_generation,
    snapshot=EXCLUDED.snapshot,approved=EXCLUDED.approved,legacy_event_order=NULL;
  PERFORM public.sdl_004_pilot_audit(p_player,assignment.organization_id,
    CASE WHEN p_approved THEN 'baseball_team_profile_approved' ELSE 'baseball_team_profile_revoked' END,
    p_player,jsonb_build_object('team_id',p_team,'assignment_id',assignment.id,'profile',snapshot,'enrollment_generation',generation));
END $$;

CREATE FUNCTION public.sdl_v5_set_team_profile(
  p_player uuid,p_team uuid,p_jersey text,p_position text,p_expected_jersey text,p_expected_position text,p_reason text
) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE assignment public.player_team_memberships;
BEGIN
  IF (p_position IS NOT NULL AND (length(btrim(p_position)) NOT BETWEEN 1 AND 120 OR p_position ~ '[[:cntrl:]]'))
     OR (p_expected_jersey IS NULL AND p_expected_position IS NOT NULL) THEN
    RAISE EXCEPTION 'Invalid team position or expected values' USING ERRCODE='22023';
  END IF;
  -- The established RPC locks club and player, verifies the team and validates the jersey.
  PERFORM public.sdl_v5_set_team_jersey(p_player,p_team,p_jersey,p_expected_jersey,p_reason);
  SELECT * INTO STRICT assignment FROM public.player_team_memberships
  WHERE player_id=p_player AND team_id=p_team AND status='active' AND end_date IS NULL AND start_date<=CURRENT_DATE
  FOR UPDATE;
  IF p_expected_jersey IS NOT NULL AND assignment.position IS DISTINCT FROM p_expected_position THEN
    RAISE EXCEPTION 'Team position changed; refresh before editing' USING ERRCODE='PT409';
  END IF;
  IF assignment.position IS DISTINCT FROM btrim(p_position) THEN
    UPDATE public.player_team_memberships SET position=btrim(p_position) WHERE id=assignment.id;
    INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,player_id,action,reason)
    VALUES(auth.uid(),assignment.organization_id,p_team,p_player,'team_position_changed',p_reason);
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_baseball_profile(p_player uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  player public.players;
  selected_assignment uuid;
  selected_team uuid;
  team_count integer;
  club_ok boolean;
  team_ok boolean;
  all_teams_ok boolean;
  team_snapshot jsonb;
BEGIN
  IF NOT public.sdl_004_pilot_can_measure(p_player) THEN
    RAISE EXCEPTION 'Profile access denied' USING ERRCODE='42501';
  END IF;
  SELECT * INTO player FROM public.players WHERE id=p_player;
  SELECT count(*),min(m.id::text)::uuid,min(m.team_id::text)::uuid,
    coalesce(bool_and(sdl_rbac_v5.team_profile_approved(m.id)),false)
    INTO team_count,selected_assignment,selected_team,all_teams_ok
  FROM public.player_team_memberships m
  JOIN public.teams t ON t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active'
  WHERE m.player_id=p_player AND m.organization_id=player.organization_id AND m.status='active'
    AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE;
  club_ok:=public.sdl_004_pilot_profile_approved(p_player);
  IF team_count=1 THEN
    team_snapshot:=sdl_rbac_v5.team_profile_snapshot(selected_assignment);
    team_ok:=all_teams_ok;
  ELSE
    selected_team:=NULL;
  END IF;
  RETURN jsonb_build_object('player_id',p_player,'team_id',selected_team,
    'preferred_name',player.preferred_name,'throws',player.throws,'bats',player.bats,
    'jersey',CASE WHEN team_count=0 THEN to_jsonb(player.jersey) ELSE team_snapshot->'jersey' END,
    'position',CASE WHEN team_count=0 THEN to_jsonb(player.position) ELSE team_snapshot->'position' END,
    'club_profile',sdl_rbac_v5.club_profile_snapshot(p_player),'team_profile',team_snapshot,
    'club_approved',club_ok,'team_approved',team_ok,'approved',club_ok AND all_teams_ok,
    'jersey_requires_team_review',false,'team_selection_required',team_count>1);
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_team_baseball_profile(p_player uuid,p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE assignment uuid; snapshot jsonb; club_ok boolean; team_ok boolean;
BEGIN
  IF NOT (sdl_rbac_v5.performance_team_access(p_player,p_team,'staff')
       OR sdl_rbac_v5.performance_team_access(p_player,p_team,'guardian')) THEN
    RAISE EXCEPTION 'Profile team access denied' USING ERRCODE='42501';
  END IF;
  SELECT id INTO STRICT assignment FROM public.player_team_memberships
  WHERE player_id=p_player AND team_id=p_team AND status='active' AND end_date IS NULL AND start_date<=CURRENT_DATE;
  snapshot:=sdl_rbac_v5.team_profile_snapshot(assignment);
  club_ok:=public.sdl_004_pilot_profile_approved(p_player);
  team_ok:=sdl_rbac_v5.team_profile_approved(assignment);
  RETURN sdl_rbac_v5.club_profile_snapshot(p_player) || jsonb_build_object(
    'player_id',p_player,'team_id',p_team,'jersey',snapshot->'jersey','position',snapshot->'position',
    'club_profile',sdl_rbac_v5.club_profile_snapshot(p_player),'team_profile',snapshot,
    'club_approved',club_ok,'team_approved',team_ok,'approved',club_ok AND team_ok,
    'jersey_requires_team_review',false,'team_selection_required',false);
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_approve_profile(p_player uuid,p_approved boolean)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE team_count integer; selected_team uuid; assignment uuid;
BEGIN
  PERFORM 1 FROM public.players WHERE id=p_player FOR UPDATE;
  PERFORM public.sdl_v5_review_club_profile(p_player,p_approved,sdl_rbac_v5.club_profile_snapshot(p_player));
  SELECT count(*),min(m.team_id::text)::uuid,min(m.id::text)::uuid INTO team_count,selected_team,assignment
  FROM public.player_team_memberships m JOIN public.teams t
    ON t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active'
  WHERE m.player_id=p_player AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE;
  -- Existing single-team clients retain their combined review. Multiple teams require explicit reviews.
  IF team_count=1 THEN
    PERFORM public.sdl_v5_review_team_profile(p_player,selected_team,p_approved,sdl_rbac_v5.team_profile_snapshot(assignment));
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_clubhouse_roster(p_team_id uuid)
 RETURNS TABLE(id uuid, team_id uuid, team_name text, preferred_name text, jersey text, "position" text, throws text, bats text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_clubhouse_member(p_team_id) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT DISTINCT p.id,t.id,t.name,p.preferred_name,coalesce(pm.jersey,p.jersey),pm.position,p.throws,p.bats
 FROM public.teams t JOIN public.player_team_memberships pm ON pm.team_id=t.id AND pm.organization_id=t.organization_id
 JOIN public.players p ON p.id=pm.player_id AND p.organization_id=t.organization_id
 JOIN public.sdl_statistic_consents c ON c.id=public.sdl_004_statistics_consent(public.sdl_004_statistics_enrollment(p.id))
 WHERE t.id=p_team_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE AND c.share_roster AND public.sdl_004_pilot_profile_approved(p.id) AND sdl_rbac_v5.team_profile_approved(pm.id)
 ORDER BY p.preferred_name,p.id LIMIT 100;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_clubhouse_leaderboard(p_team_id uuid)
 RETURNS TABLE(id uuid, player_id uuid, team_id uuid, team_name text, metric text, preferred_name text, jersey text, value numeric, unit text, rank integer, recorded_at text, protocol_id text, protocol_label text, distance_m numeric)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_clubhouse_member(p_team_id) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 RETURN QUERY WITH eligible AS(
 SELECT DISTINCT a.id,a.player_id,a.athlete_id,t.id AS team_id,t.name AS team_name,a.metric,p.preferred_name,coalesce(pm.jersey,p.jersey) AS jersey,a.value,a.recorded_at,a.approved_at,proto.id AS protocol_id,proto.label AS protocol_label,proto.unit,proto.distance_m
 FROM public.sdl_official_statistics a JOIN public.sdl_measurement_protocols proto ON proto.id=a.protocol_id AND proto.metric=a.metric AND proto.active
 JOIN public.players p ON p.id=a.player_id AND p.athlete_id=a.athlete_id AND p.organization_id=a.organization_id
 JOIN public.sdl_club_enrollments e ON e.id=a.enrollment_id AND e.generation=a.enrollment_generation AND e.id=public.sdl_004_statistics_enrollment(p.id)
 JOIN public.sdl_statistic_consents c ON c.id=public.sdl_004_statistics_consent(e.id)
 JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=p.organization_id JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=p.organization_id
 WHERE t.id=p_team_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE AND a.invalidated_at IS NULL AND sdl_rbac_v5.current_measurement_session(a.session_id) AND c.share_roster AND public.sdl_004_pilot_profile_approved(p.id) AND sdl_rbac_v5.team_profile_approved(pm.id) AND (c.policy_version<>'baseball-sessions-v5' OR EXISTS(SELECT 1 FROM sdl_rbac_v5.shared_protocols cat WHERE cat.protocol_id=proto.id AND cat.notice=c.policy_version)) AND a.metric=ANY(c.metrics) AND a.source_hash=public.sdl_004_statistics_source_hash(a.session_id)
 ), latest AS(SELECT DISTINCT ON(x.athlete_id,x.protocol_id) x.* FROM eligible x ORDER BY x.athlete_id,x.protocol_id,x.recorded_at DESC,x.approved_at DESC,x.id),
 ranked AS(SELECT x.*,row_number()OVER(PARTITION BY x.protocol_id ORDER BY CASE WHEN x.metric='sprint_time' THEN x.value ELSE -x.value END,x.athlete_id)::integer AS place FROM latest x)
 SELECT x.id,x.player_id,x.team_id,x.team_name,x.metric,x.preferred_name,x.jersey,x.value,x.unit,x.place,x.recorded_at::text,x.protocol_id,x.protocol_label,x.distance_m FROM ranked x WHERE x.place<=3 ORDER BY x.protocol_id,x.place;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_coach_roster()
 RETURNS TABLE(id uuid, team_id uuid, team_name text, jersey text, preferred_name text, name text, "position" text, throws text, bats text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT p.id,t.id,t.name::text,coalesce(pm.jersey,p.jersey)::text,
  coalesce(nullif(p.preferred_name,''),nullif(p.name,''),'Player')::text,
  coalesce(nullif(p.preferred_name,''),nullif(p.name,''),'Player')::text,
  pm.position::text,p.throws::text,p.bats::text
 FROM public.player_team_memberships pm
 JOIN public.players p ON p.id=pm.player_id AND p.organization_id=pm.organization_id
 JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=pm.organization_id
 WHERE sdl_rbac_v5.active_actor() AND sdl_rbac_v5.has_team_staff_role(t.id,'coach')
 AND sdl_rbac_v5.has_player_role(p.id,'coach')
 AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE;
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
  SELECT p.id,p.preferred_name,coalesce((SELECT m.jersey FROM public.player_team_memberships m
    WHERE m.player_id=p.id AND m.team_id=p_team AND m.organization_id=p.organization_id
      AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE),p.jersey) AS jersey,
  CASE WHEN p_team IS NULL THEN p.position ELSE (SELECT m.position FROM public.player_team_memberships m
    WHERE m.player_id=p.id AND m.team_id=p_team AND m.organization_id=p.organization_id
      AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE) END AS position,p.throws,p.bats,p.organization_id,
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

CREATE OR REPLACE FUNCTION public.sdl_v5_approve_transfer(p_request uuid, p_as text, p_jersey text, p_reason text)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE r sdl_rbac_v5.transfers;src uuid;dst uuid;p public.players;new_player uuid;team_jersey text;team_position text;new_assignment uuid;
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
   SELECT jersey,position INTO team_jersey,team_position FROM public.player_team_memberships WHERE id=r.source_membership;
   UPDATE public.player_team_memberships SET status='inactive',end_date=CURRENT_DATE WHERE id=r.source_membership;
 ELSE
   -- The destination administrator must perform final registration so another
   -- role cannot choose or change destination registration details.
   IF p_as<>'destination' OR r.guardian IS NULL THEN RETURN false; END IF;
   IF NOT public.sdl_004_guardian_athlete(r.guardian,p.athlete_id) THEN RAISE EXCEPTION 'Guardian approval expired' USING ERRCODE='PT409'; END IF;
   IF p_jersey IS NULL OR p_jersey !~ '^[0-9]{1,2}$' OR EXISTS(SELECT 1 FROM public.players WHERE organization_id=dst AND athlete_id=p.athlete_id)
   THEN RAISE EXCEPTION 'Destination registration requires review' USING ERRCODE='PT409'; END IF;
   team_jersey:=p_jersey;
   INSERT INTO public.players(athlete_id,organization_id,preferred_name,jersey) VALUES(p.athlete_id,dst,p.preferred_name,p_jersey) RETURNING id INTO new_player;
   INSERT INTO public.sdl_club_enrollments(athlete_id,organization_id) VALUES(p.athlete_id,dst);
   UPDATE public.player_team_memberships SET status='inactive',end_date=greatest(start_date,CURRENT_DATE)
   WHERE player_id=p.id AND organization_id=src AND end_date IS NULL;
   UPDATE public.sdl_club_enrollments SET status='ended',ended_at=now() WHERE id=r.enrollment;
 END IF;
 INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status,jersey)
 VALUES(new_player,r.destination_team,dst,CURRENT_DATE,'active',team_jersey) RETURNING id INTO new_assignment;
 IF src=dst THEN
   UPDATE public.player_team_memberships SET position=team_position
   WHERE id=new_assignment AND position IS DISTINCT FROM team_position;
 END IF;
 UPDATE sdl_rbac_v5.transfers SET completed_at=now() WHERE id=r.id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,player_id,target_id,reason)
 VALUES(auth.uid(),'transfer_completed',dst,r.destination_team,new_player,r.id,p_reason);
 RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_edit_profile(p_player uuid, p_fields jsonb, p_expected jsonb, p_reason text, p_case uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players;old_fields jsonb;k text;v text;registration boolean;eid bigint;team_count integer;effective_jersey text;effective_position text;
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
 IF p_fields ?| ARRAY['jersey','position'] THEN
   SELECT count(*), min(m.jersey), min(m.position) INTO team_count,effective_jersey,effective_position
     FROM public.player_team_memberships m
     WHERE m.player_id=p.id AND m.organization_id=p.organization_id AND m.status='active' AND m.end_date IS NULL;
   IF team_count>1 THEN RAISE EXCEPTION 'Choose a team to change jersey or position' USING ERRCODE='PT409'; END IF;
 END IF;
 old_fields:='{}';
 FOR k IN SELECT jsonb_object_keys(p_fields) LOOP
  v:=p_fields->>k;
  IF NOT (k=ANY(CASE WHEN registration THEN ARRAY['given_names','last_name','dob','hkll_reg_no']
       ELSE ARRAY['preferred_name','jersey','position','throws','bats'] END))
  OR jsonb_typeof(p_fields->k)<>'string' OR length(btrim(v)) NOT BETWEEN 1 AND 120 OR v ~ '[[:cntrl:]]'
  OR (k='jersey' AND v !~ '^[0-9]{1,2}$') OR (k IN ('throws','bats') AND v NOT IN ('L','R','S','B'))
  OR (k='dob' AND (v !~ '^\d{4}-\d{2}-\d{2}$' OR v::date>CURRENT_DATE OR v::date<'1900-01-01')) THEN
    RAISE EXCEPTION 'Invalid profile field' USING ERRCODE='22023'; END IF;
  old_fields:=old_fields||jsonb_build_object(k,CASE WHEN k='jersey' AND team_count=1 THEN to_jsonb(effective_jersey)
   WHEN k='position' AND team_count=1 THEN to_jsonb(effective_position) ELSE to_jsonb(p)->k END);
 END LOOP;
 IF old_fields<>p_expected THEN RAISE EXCEPTION 'Profile changed' USING ERRCODE='PT409'; END IF;
 UPDATE public.players SET preferred_name=coalesce(p_fields->>'preferred_name',preferred_name),
 jersey=CASE WHEN team_count=1 AND effective_jersey=p_fields->>'jersey' THEN jersey
             ELSE coalesce(p_fields->>'jersey',jersey) END,
 position=CASE WHEN team_count=1 AND effective_position=p_fields->>'position' THEN position
               ELSE coalesce(p_fields->>'position',position) END,throws=coalesce(p_fields->>'throws',throws),bats=coalesce(p_fields->>'bats',bats),
 given_names=coalesce(p_fields->>'given_names',given_names),last_name=coalesce(p_fields->>'last_name',last_name),
 dob=coalesce((p_fields->>'dob')::date,dob),hkll_reg_no=coalesce(p_fields->>'hkll_reg_no',hkll_reg_no) WHERE id=p.id;
 IF team_count=1 THEN
   -- The desired jersey can equal the profile seed even when the assignment differs.
   UPDATE public.player_team_memberships SET jersey=coalesce(p_fields->>'jersey',jersey),
     position=coalesce(p_fields->>'position',position)
   WHERE player_id=p.id AND organization_id=p.organization_id AND status='active' AND end_date IS NULL
     AND ((p_fields ? 'jersey' AND jersey IS DISTINCT FROM p_fields->>'jersey')
       OR (p_fields ? 'position' AND position IS DISTINCT FROM p_fields->>'position'));
 END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN registration THEN 'registration_changed' ELSE 'baseball_profile_changed' END,p.organization_id,p.id,p_case,p_reason) RETURNING id INTO eid;
 -- Only baseball fields have an additional historical copy. Keep legal identity out of ordinary audit projections.
 IF NOT registration THEN INSERT INTO sdl_rbac_v5.profile_revisions VALUES(eid,old_fields,p_fields); END IF;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_clubhouse_sessions(p_team uuid, p_after uuid DEFAULT NULL::uuid, p_limit integer DEFAULT 50)
 RETURNS TABLE(id uuid, player_id uuid, recorded_at date, protocol_id text, metric text, value numeric, unit text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_clubhouse_member(p_team) THEN RAISE EXCEPTION 'Team access denied' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 RETURN QUERY SELECT a.id,a.player_id,a.recorded_at::date,a.protocol_id,a.metric,a.value,proto.unit
 FROM public.teams t JOIN public.sdl_official_statistics a ON a.organization_id=t.organization_id
 JOIN public.players p ON p.id=a.player_id AND p.athlete_id=a.athlete_id AND p.organization_id=a.organization_id
 JOIN public.sdl_measurement_protocols proto ON proto.id=a.protocol_id AND proto.metric=a.metric AND proto.active
 JOIN sdl_rbac_v5.shared_protocols catalog ON catalog.protocol_id=proto.id
 JOIN public.sdl_club_enrollments e ON e.id=public.sdl_004_statistics_enrollment(p.id) AND e.id=a.enrollment_id AND e.generation=a.enrollment_generation
 JOIN public.sdl_statistic_consents c ON c.id=public.sdl_004_statistics_consent(e.id) AND c.share_roster
 WHERE (c.policy_version=catalog.notice OR EXISTS(
 SELECT 1 FROM sdl_rbac_v5.reviewed_consent_expansions x WHERE x.category='statistics'
 AND x.receipt_id=c.id AND x.enrollment_generation=e.generation AND a.metric=ANY(x.approved_metrics)))
 AND t.id=p_team AND (p_after IS NULL OR a.id>p_after) AND a.invalidated_at IS NULL AND sdl_rbac_v5.current_measurement_session(a.session_id)
 AND public.sdl_004_pilot_profile_approved(p.id) AND a.source_hash=public.sdl_004_statistics_source_hash(a.session_id)
 AND EXISTS(SELECT 1 FROM public.player_team_memberships pm WHERE pm.team_id=t.id AND pm.player_id=p.id
 AND pm.organization_id=t.organization_id AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL
 AND sdl_rbac_v5.team_profile_approved(pm.id))
 ORDER BY a.id LIMIT p_limit;
END;
$function$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.club_profile_snapshot(uuid),sdl_rbac_v5.team_profile_snapshot(uuid),
  sdl_rbac_v5.team_profile_approved(uuid),sdl_rbac_v5.seed_team_position(),sdl_rbac_v5.invalidate_team_profile_review()
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_v5_review_club_profile(uuid,boolean,jsonb),
  public.sdl_v5_review_team_profile(uuid,uuid,boolean,jsonb),
  public.sdl_v5_set_team_profile(uuid,uuid,text,text,text,text,text)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_review_club_profile(uuid,boolean,jsonb),
  public.sdl_v5_review_team_profile(uuid,uuid,boolean,jsonb),
  public.sdl_v5_set_team_profile(uuid,uuid,text,text,text,text,text) TO authenticated;

COMMIT;
