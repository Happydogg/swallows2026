BEGIN;
SET LOCAL lock_timeout = '5s';

LOCK TABLE public.players, public.player_team_memberships IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF to_regclass('public.players_jersey_normalized_key') IS NULL THEN
    RAISE EXCEPTION 'Expected legacy jersey index is missing';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.players WHERE athlete_id IS NOT NULL AND organization_id IS NOT NULL
    GROUP BY athlete_id, organization_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate athlete/club records require owner reconciliation';
  END IF;
END $$;

CREATE UNIQUE INDEX players_one_record_per_athlete_club
  ON public.players (athlete_id, organization_id)
  WHERE athlete_id IS NOT NULL AND organization_id IS NOT NULL;

-- Keep the legacy profile number as the seed for clients and RPCs without team context.
ALTER TABLE public.player_team_memberships ADD COLUMN jersey text;
UPDATE public.player_team_memberships m SET jersey = p.jersey
FROM public.players p
WHERE p.id = m.player_id AND p.organization_id = m.organization_id
  AND m.status = 'active' AND m.end_date IS NULL;
ALTER TABLE public.player_team_memberships
  ADD CONSTRAINT ptm_jersey_format CHECK (jersey ~ '^[0-9]{1,2}$'),
  ADD CONSTRAINT ptm_open_active_jersey CHECK (status <> 'active' OR end_date IS NOT NULL OR jersey IS NOT NULL);
CREATE UNIQUE INDEX ptm_team_jersey_normalized_key
  ON public.player_team_memberships (team_id, (jersey::integer))
  WHERE status = 'active' AND end_date IS NULL;
DROP INDEX public.players_jersey_normalized_key;

CREATE FUNCTION sdl_rbac_v5.preserve_player_identity() RETURNS trigger
LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  IF (OLD.athlete_id IS NOT NULL AND OLD.athlete_id IS DISTINCT FROM NEW.athlete_id)
     OR (OLD.organization_id IS NOT NULL AND OLD.organization_id IS DISTINCT FROM NEW.organization_id) THEN
    RAISE EXCEPTION 'Player identity or club cannot be reassigned' USING ERRCODE = 'PT409';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_preserve_player_identity BEFORE UPDATE OF athlete_id, organization_id ON public.players
  FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.preserve_player_identity();

CREATE FUNCTION sdl_rbac_v5.seed_team_jersey() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF NEW.status = 'active' AND NEW.end_date IS NULL AND NEW.jersey IS NULL THEN
    SELECT p.jersey INTO NEW.jersey FROM public.players p
    WHERE p.id = NEW.player_id AND p.organization_id = NEW.organization_id FOR SHARE;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_seed_team_jersey BEFORE INSERT OR UPDATE OF jersey, status, end_date ON public.player_team_memberships
  FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.seed_team_jersey();

CREATE FUNCTION sdl_rbac_v5.sync_legacy_jersey() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (SELECT count(*) FROM public.player_team_memberships m
      WHERE m.player_id = NEW.id AND m.status = 'active' AND m.end_date IS NULL) > 1 THEN
    RAISE EXCEPTION 'Choose a team to change this jersey' USING ERRCODE = 'PT409';
  END IF;
  UPDATE public.player_team_memberships SET jersey = NEW.jersey
  WHERE player_id = NEW.id AND status = 'active' AND end_date IS NULL;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_sync_legacy_jersey AFTER UPDATE OF jersey ON public.players
  FOR EACH ROW WHEN (OLD.jersey IS DISTINCT FROM NEW.jersey)
  EXECUTE FUNCTION sdl_rbac_v5.sync_legacy_jersey();

CREATE FUNCTION sdl_rbac_v5.clubhouse_jersey(p_player uuid) RETURNS text
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT CASE count(DISTINCT m.jersey)
    WHEN 0 THEN p.jersey WHEN 1 THEN min(m.jersey) ELSE NULL END
  FROM public.players p
  LEFT JOIN public.player_team_memberships m ON m.player_id=p.id AND m.organization_id=p.organization_id
    AND m.status='active' AND m.end_date IS NULL
    AND EXISTS (SELECT FROM public.teams t WHERE t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active')
  WHERE p.id=p_player
  GROUP BY p.jersey;
$$;

CREATE FUNCTION sdl_rbac_v5.invalidate_team_jersey_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  review_action text;
  review_jersey text;
BEGIN
  IF NEW.status <> 'active' OR NEW.end_date IS NOT NULL THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' OR OLD.status <> 'active' OR OLD.end_date IS NOT NULL THEN
    -- A same-club move inserts a row with the same reviewed jersey.
    SELECT e.action,e.details->'profile'->>'jersey' INTO review_action,review_jersey
      FROM public.sdl_pilot_events e WHERE e.target=NEW.player_id
        AND e.action IN ('baseball_profile_approved','baseball_profile_revoked','baseball_profile_changed')
      ORDER BY e.event_order DESC LIMIT 1;
    IF review_action IS DISTINCT FROM 'baseball_profile_approved' OR review_jersey IS NOT DISTINCT FROM NEW.jersey THEN
      RETURN NEW;
    END IF;
  ELSIF OLD.jersey IS NOT DISTINCT FROM NEW.jersey THEN
    RETURN NEW;
  END IF;
  PERFORM public.sdl_004_pilot_audit(NEW.player_id, NEW.organization_id, 'baseball_profile_changed', NEW.player_id, '{}'::jsonb);
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_invalidate_team_jersey_approval AFTER INSERT OR UPDATE OF jersey, status, end_date ON public.player_team_memberships
  FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.invalidate_team_jersey_approval();

CREATE FUNCTION public.sdl_v5_set_team_jersey(p_player uuid, p_team uuid, p_jersey text, p_expected text, p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  club uuid;
  assignment uuid;
  number text;
BEGIN
  IF NOT sdl_rbac_v5.team_role_gate(p_team, 'manage_roster') THEN
    RAISE EXCEPTION 'Roster access denied' USING ERRCODE = '42501';
  END IF;
  IF p_jersey IS NULL OR p_jersey !~ '^[0-9]{1,2}$'
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid jersey change' USING ERRCODE = '22023';
  END IF;
  SELECT organization_id INTO club FROM public.teams WHERE id = p_team AND status = 'active';
  PERFORM 1 FROM public.organizations WHERE id = club FOR UPDATE;
  PERFORM 1 FROM public.players WHERE id = p_player AND organization_id = club FOR UPDATE;
  IF NOT FOUND OR NOT sdl_rbac_v5.team_role_gate(p_team, 'manage_roster')
     OR public.sdl_004_statistics_enrollment(p_player) IS NULL THEN
    RAISE EXCEPTION 'Roster access denied' USING ERRCODE = '42501';
  END IF;
  SELECT id, jersey INTO assignment, number FROM public.player_team_memberships
  WHERE player_id = p_player AND team_id = p_team AND organization_id = club AND status = 'active'
    AND end_date IS NULL AND start_date <= CURRENT_DATE FOR UPDATE;
  IF number IS DISTINCT FROM p_expected THEN
    RAISE EXCEPTION 'Roster changed' USING ERRCODE = 'PT409';
  END IF;
  IF assignment IS NULL THEN
    -- Same add authority as sdl_v5_set_roster. A manager cannot bypass the transfer gate.
    IF NOT sdl_rbac_v5.is_club_admin(club) AND EXISTS (
      SELECT 1 FROM public.player_team_memberships
      WHERE player_id = p_player AND team_id <> p_team AND end_date IS NULL AND status = 'active'
    ) THEN
      RAISE EXCEPTION 'Transfer approval required' USING ERRCODE = '42501';
    END IF;
    INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status,jersey)
    VALUES (p_player,p_team,club,CURRENT_DATE,'active',p_jersey);
  ELSIF number <> p_jersey THEN
    UPDATE public.player_team_memberships SET jersey = p_jersey WHERE id = assignment;
  ELSE
    RETURN;
  END IF;
  INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,player_id,action,reason)
  VALUES (auth.uid(),club,p_team,p_player,CASE WHEN assignment IS NULL THEN 'roster_added' ELSE 'team_jersey_changed' END,p_reason);
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Roster or jersey conflict' USING ERRCODE = 'PT409';
END $$;

CREATE TABLE sdl_rbac_v5.additional_club_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  athlete uuid NOT NULL REFERENCES public.athletes(id),
  source_player uuid NOT NULL REFERENCES public.players(id),
  source_team uuid NOT NULL REFERENCES public.teams(id),
  source_enrollment uuid NOT NULL REFERENCES public.sdl_club_enrollments(id),
  source_generation uuid NOT NULL,
  destination_team uuid NOT NULL REFERENCES public.teams(id),
  destination_club uuid NOT NULL REFERENCES public.organizations(id),
  guardian uuid NOT NULL REFERENCES public.profiles(id),
  preferred_name text CHECK (length(preferred_name) BETWEEN 1 AND 120),
  expires_at timestamptz NOT NULL DEFAULT now() + interval '7 days',
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','expired','revoked','approved')),
  CHECK ((status = 'pending') = (preferred_name IS NOT NULL))
);
ALTER TABLE sdl_rbac_v5.additional_club_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE sdl_rbac_v5.additional_club_requests FROM PUBLIC, anon, authenticated, service_role;
CREATE UNIQUE INDEX additional_club_one_pending
  ON sdl_rbac_v5.additional_club_requests (athlete, destination_club) WHERE status = 'pending';

CREATE FUNCTION sdl_rbac_v5.additional_club_source_valid(r sdl_rbac_v5.additional_club_requests)
RETURNS boolean LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT public.sdl_004_guardian_athlete(r.guardian,r.athlete) AND EXISTS (
    SELECT 1 FROM public.sdl_club_enrollments e
    JOIN public.organizations o ON o.id = e.organization_id AND o.status = 'active'
    JOIN public.players p ON p.id = r.source_player AND p.organization_id = o.id AND p.athlete_id = r.athlete
    JOIN public.player_team_memberships m ON m.player_id = p.id AND m.organization_id = o.id
    JOIN public.teams t ON t.id = m.team_id AND t.organization_id = o.id AND t.status = 'active'
    JOIN public.team_memberships tm ON tm.team_id = t.id AND tm.user_id = r.guardian AND tm.role = 'parent' AND tm.status = 'active'
    WHERE e.id = r.source_enrollment AND e.generation = r.source_generation AND e.athlete_id = r.athlete
      AND e.status = 'active' AND e.ended_at IS NULL AND e.started_at <= now()
      AND t.id = r.source_team AND m.status = 'active' AND m.end_date IS NULL AND m.start_date <= CURRENT_DATE
      AND sdl_rbac_v5.guardian_team_allowed(r.guardian,o.id,t.id)
  );
$$;

CREATE FUNCTION sdl_rbac_v5.revoke_additional_club_on_unlink() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF OLD.status = 'verified' AND
     (TG_OP = 'DELETE' OR ROW(OLD.athlete_id,OLD.user_id,OLD.status) IS DISTINCT FROM ROW(NEW.athlete_id,NEW.user_id,NEW.status)) THEN
    UPDATE sdl_rbac_v5.additional_club_requests SET status = 'revoked', preferred_name = NULL
    WHERE guardian = OLD.user_id AND athlete = OLD.athlete_id AND status = 'pending';
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER sdl_revoke_additional_club_on_unlink
  AFTER DELETE OR UPDATE OF athlete_id, user_id, status ON public.athlete_guardians
  FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.revoke_additional_club_on_unlink();

CREATE FUNCTION public.sdl_v5_request_additional_club(
  p_source_player uuid, p_source_team uuid, p_destination_team uuid, p_name text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r sdl_rbac_v5.additional_club_requests;
  source_club uuid;
BEGIN
  IF NOT sdl_rbac_v5.active_actor() THEN
    RAISE EXCEPTION 'Enrollment request denied' USING ERRCODE = '42501';
  END IF;
  IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 OR p_name ~ '[[:cntrl:]]' THEN
    RAISE EXCEPTION 'Invalid preferred name' USING ERRCODE = '22023';
  END IF;
  r.guardian := auth.uid();
  r.source_player := p_source_player;
  r.source_team := p_source_team;
  r.destination_team := p_destination_team;
  SELECT p.athlete_id, p.organization_id, e.id, e.generation
    INTO r.athlete, source_club, r.source_enrollment, r.source_generation
  FROM public.players p JOIN public.sdl_club_enrollments e ON e.id = public.sdl_004_statistics_enrollment(p.id)
  WHERE p.id = p_source_player;
  IF NOT sdl_rbac_v5.additional_club_source_valid(r) THEN
    RAISE EXCEPTION 'Enrollment request denied' USING ERRCODE = '42501';
  END IF;
  SELECT t.organization_id INTO r.destination_club FROM public.teams t
  JOIN public.organizations o ON o.id = t.organization_id AND o.status = 'active'
  WHERE t.id = p_destination_team AND t.status = 'active';
  IF r.destination_club IS NULL OR r.destination_club = source_club THEN
    RAISE EXCEPTION 'Enrollment request denied' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.athletes WHERE id = r.athlete FOR NO KEY UPDATE;
  PERFORM 1 FROM public.athlete_guardians
  WHERE athlete_id = r.athlete AND user_id = r.guardian AND status = 'verified' FOR SHARE;
  IF NOT FOUND OR NOT sdl_rbac_v5.additional_club_source_valid(r) THEN
    RAISE EXCEPTION 'Enrollment request denied' USING ERRCODE = '42501';
  END IF;
  UPDATE sdl_rbac_v5.additional_club_requests SET status = 'expired', preferred_name = NULL
  WHERE athlete = r.athlete AND destination_club = r.destination_club AND status = 'pending' AND expires_at <= now();
  INSERT INTO sdl_rbac_v5.additional_club_requests
    (athlete,source_player,source_team,source_enrollment,source_generation,destination_team,destination_club,guardian,preferred_name)
  VALUES
    (r.athlete,r.source_player,r.source_team,r.source_enrollment,r.source_generation,r.destination_team,r.destination_club,r.guardian,btrim(p_name))
  RETURNING id INTO r.id;
  INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,action,target_id,reason)
  VALUES (r.guardian,source_club,r.source_team,'additional_club_requested',r.id,'Verified guardian authorized an additional club');
  RETURN r.id;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'An authorization is already pending' USING ERRCODE = 'PT409';
END $$;

CREATE FUNCTION public.sdl_v5_review_additional_club(p_request uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE r sdl_rbac_v5.additional_club_requests;
BEGIN
  SELECT * INTO r FROM sdl_rbac_v5.additional_club_requests WHERE id = p_request;
  IF NOT FOUND OR auth.uid() = r.guardian OR NOT sdl_rbac_v5.is_club_admin(r.destination_club)
     OR r.status <> 'pending' OR r.expires_at <= now() OR NOT sdl_rbac_v5.additional_club_source_valid(r)
     OR NOT EXISTS (SELECT 1 FROM public.teams WHERE id = r.destination_team AND organization_id = r.destination_club AND status = 'active') THEN
    RAISE EXCEPTION 'Enrollment request unavailable' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object('team_id',r.destination_team,'preferred_name',r.preferred_name,'expires_at',r.expires_at);
END $$;

CREATE FUNCTION public.sdl_v5_revoke_additional_club(p_request uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE r sdl_rbac_v5.additional_club_requests;
BEGIN
  UPDATE sdl_rbac_v5.additional_club_requests SET status = 'revoked', preferred_name = NULL
  WHERE id = p_request AND guardian = auth.uid() AND status = 'pending' AND sdl_rbac_v5.active_actor()
  RETURNING * INTO r;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment request unavailable' USING ERRCODE = '42501';
  END IF;
  INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,action,target_id,reason)
  SELECT auth.uid(), organization_id, r.source_team, 'additional_club_revoked',r.id,'Guardian revoked pending authorization'
  FROM public.teams WHERE id = r.source_team;
END $$;

CREATE FUNCTION public.sdl_v5_approve_additional_club(p_request uuid, p_jersey text, p_reason text)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE
  r sdl_rbac_v5.additional_club_requests;
  player uuid;
  source_club uuid;
BEGIN
  SELECT * INTO r FROM sdl_rbac_v5.additional_club_requests WHERE id = p_request;
  IF NOT FOUND OR auth.uid() = r.guardian OR NOT sdl_rbac_v5.is_club_admin(r.destination_club) THEN
    RAISE EXCEPTION 'Enrollment request unavailable' USING ERRCODE = '42501';
  END IF;
  IF p_jersey IS NULL OR p_jersey !~ '^[0-9]{1,2}$'
     OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
    RAISE EXCEPTION 'Invalid destination registration' USING ERRCODE = '22023';
  END IF;
  -- Lock in the same order as guardian issuance/unlink before checking request status.
  PERFORM 1 FROM public.athlete_guardians
  WHERE athlete_id = r.athlete AND user_id = r.guardian AND status = 'verified' FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Enrollment authorization changed' USING ERRCODE = 'PT409';
  END IF;
  SELECT * INTO r FROM sdl_rbac_v5.additional_club_requests WHERE id = p_request FOR UPDATE;
  -- Serialize against the existing club-level restriction and roster writers.
  SELECT organization_id INTO source_club FROM public.sdl_club_enrollments WHERE id = r.source_enrollment;
  PERFORM 1 FROM public.organizations WHERE id IN (source_club, r.destination_club) ORDER BY id FOR UPDATE;
  PERFORM 1 FROM public.teams
  WHERE id = r.destination_team AND organization_id = r.destination_club AND status = 'active' FOR SHARE;
  IF NOT FOUND OR NOT sdl_rbac_v5.is_club_admin(r.destination_club) THEN
    RAISE EXCEPTION 'Enrollment request unavailable' USING ERRCODE = '42501';
  END IF;
  PERFORM 1 FROM public.sdl_club_enrollments WHERE id = r.source_enrollment FOR SHARE;
  PERFORM 1 FROM public.player_team_memberships
  WHERE player_id = r.source_player AND team_id = r.source_team AND status = 'active' AND end_date IS NULL FOR SHARE;
  IF r.status <> 'pending' OR r.expires_at <= clock_timestamp() OR NOT sdl_rbac_v5.additional_club_source_valid(r) THEN
    RAISE EXCEPTION 'Enrollment authorization changed' USING ERRCODE = 'PT409';
  END IF;
  IF EXISTS (SELECT 1 FROM public.players WHERE athlete_id = r.athlete AND organization_id = r.destination_club)
     OR EXISTS (SELECT 1 FROM public.sdl_club_enrollments
       WHERE athlete_id = r.athlete AND organization_id = r.destination_club AND status = 'active') THEN
    RAISE EXCEPTION 'Destination registration requires review' USING ERRCODE = 'PT409';
  END IF;
  INSERT INTO public.players(athlete_id,organization_id,preferred_name,jersey)
  VALUES (r.athlete,r.destination_club,r.preferred_name,p_jersey) RETURNING id INTO player;
  INSERT INTO public.sdl_club_enrollments(athlete_id,organization_id) VALUES (r.athlete,r.destination_club);
  INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status)
  VALUES (player,r.destination_team,r.destination_club,CURRENT_DATE,'active');
  UPDATE sdl_rbac_v5.additional_club_requests SET status = 'approved', preferred_name = NULL WHERE id = r.id;
  INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,player_id,action,target_id,reason)
  VALUES (auth.uid(),r.destination_club,r.destination_team,player,'additional_club_approved',r.id,p_reason);
  RETURN player;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Destination registration or jersey conflict' USING ERRCODE = 'PT409';
END $$;

REVOKE ALL ON FUNCTION
  sdl_rbac_v5.preserve_player_identity(), sdl_rbac_v5.seed_team_jersey(), sdl_rbac_v5.sync_legacy_jersey(),
  sdl_rbac_v5.invalidate_team_jersey_approval(), sdl_rbac_v5.clubhouse_jersey(uuid),
  sdl_rbac_v5.additional_club_source_valid(sdl_rbac_v5.additional_club_requests), sdl_rbac_v5.revoke_additional_club_on_unlink()
FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION
  public.sdl_v5_request_additional_club(uuid,uuid,uuid,text),
  public.sdl_v5_review_additional_club(uuid), public.sdl_v5_revoke_additional_club(uuid),
  public.sdl_v5_approve_additional_club(uuid,text,text), public.sdl_v5_set_team_jersey(uuid,uuid,text,text,text)
FROM PUBLIC, anon, authenticated, service_role;
GRANT EXECUTE ON FUNCTION
  public.sdl_v5_request_additional_club(uuid,uuid,uuid,text),
  public.sdl_v5_review_additional_club(uuid), public.sdl_v5_revoke_additional_club(uuid),
  public.sdl_v5_approve_additional_club(uuid,text,text), public.sdl_v5_set_team_jersey(uuid,uuid,text,text,text)
TO authenticated;

-- Preserve the existing authorization, ACLs and signatures of the scoped consumers.
DO $$
BEGIN
 IF EXISTS (
   SELECT FROM (VALUES
   ('public.sdl_004_clubhouse_leaderboard(uuid)','856eef342f70c177d573dc126af336b2'),
   ('public.sdl_004_clubhouse_roster(uuid)','b155d4deb608221b6ec8bcfc47fe2875'),
   ('public.sdl_004_coach_roster()','944fb62911f8ae7f968b8a368079f18c'),
   ('public.sdl_v5_approve_transfer(uuid,text,text,text)','390a5f962f80ae86dedd7fc88623003d'),
   ('public.sdl_v5_authorized_roster(text,uuid,uuid,uuid,integer)','c34ec56c417ba6c79dd3e8feb8d06398'),
   ('public.sdl_004_pilot_baseball_profile(uuid)','4eb8bc3557cc209743d33eda6279f353'),
   ('public.sdl_004_pilot_approve_profile(uuid,boolean)','eab20387d50179db1fa9ade59b275659'),
   ('public.sdl_v5_edit_profile(uuid,jsonb,jsonb,text,uuid)','587bb05cdd3b1f87822755e0ba46575f'),
   ('public.sdl_004_pilot_profile_approved(uuid)','6b5c2d09f9154adc39d3ec9687802aab')
   ) d(signature,body_md5)
   LEFT JOIN pg_catalog.pg_proc p ON p.oid = to_regprocedure(d.signature)
   WHERE md5(p.prosrc) IS DISTINCT FROM d.body_md5
 ) THEN
   RAISE EXCEPTION 'Reconcile transfer and roster definitions before applying SDL-004B';
 END IF;
END $$;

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
 RETURN QUERY SELECT DISTINCT p.id,t.id,t.name,p.preferred_name,coalesce(pm.jersey,p.jersey),p.position,p.throws,p.bats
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
 SELECT p.id,t.id,t.name::text,coalesce(pm.jersey,p.jersey)::text,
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
DECLARE r sdl_rbac_v5.transfers;src uuid;dst uuid;p public.players;new_player uuid;team_jersey text;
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
   SELECT jersey INTO team_jersey FROM public.player_team_memberships WHERE id=r.source_membership;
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
 VALUES(new_player,r.destination_team,dst,CURRENT_DATE,'active',team_jersey);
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
  SELECT p.id,p.preferred_name,coalesce((SELECT m.jersey FROM public.player_team_memberships m
    WHERE m.player_id=p.id AND m.team_id=p_team AND m.organization_id=p.organization_id
      AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE),p.jersey) AS jersey,p.position,p.throws,p.bats,p.organization_id,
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
   AND ev.details->'profile'->>'jersey'=sdl_rbac_v5.clubhouse_jersey(p.id)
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
DECLARE number text;
BEGIN
 IF NOT public.sdl_004_pilot_can_measure(p_player)THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501';END IF;
 number:=sdl_rbac_v5.clubhouse_jersey(p_player);
 RETURN(SELECT jsonb_build_object('player_id',id,'preferred_name',preferred_name,'jersey',number,'jersey_requires_team_review',number IS NULL,'position',position,'throws',throws,'bats',bats,'approved',public.sdl_004_pilot_profile_approved(id))FROM public.players WHERE id=p_player);
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_approve_profile(p_player uuid, p_approved boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players%ROWTYPE;e public.sdl_club_enrollments%ROWTYPE;number text;BEGIN
 SELECT * INTO p FROM public.players WHERE id=p_player FOR UPDATE;
 IF NOT public.sdl_004_session_active() OR NOT public.sdl_004_coach_for((SELECT auth.uid()),p_player)THEN RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501';END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p_player)FOR SHARE;
 IF e.id IS NULL OR p_approved IS NULL THEN RAISE EXCEPTION 'Active enrollment and explicit approval required' USING ERRCODE='22023';END IF;
 number:=sdl_rbac_v5.clubhouse_jersey(p_player);
 IF p_approved AND number IS NULL THEN
   RAISE EXCEPTION 'Multiple team jerseys require a team-scoped review' USING ERRCODE='PT409';
 END IF;
 PERFORM public.sdl_004_pilot_audit(p.id,p.organization_id,CASE WHEN p_approved THEN 'baseball_profile_approved' ELSE 'baseball_profile_revoked' END,p.id,
 jsonb_build_object('enrollment_generation',e.generation,'profile',jsonb_build_object('preferred_name',p.preferred_name,'jersey',number,'position',p.position,'throws',p.throws,'bats',p.bats)));
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_edit_profile(p_player uuid, p_fields jsonb, p_expected jsonb, p_reason text, p_case uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players;old_fields jsonb;k text;v text;registration boolean;eid bigint;team_count integer;effective_jersey text;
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
 IF p_fields ? 'jersey' THEN
   SELECT count(*), min(m.jersey) INTO team_count,effective_jersey
     FROM public.player_team_memberships m
     WHERE m.player_id=p.id AND m.organization_id=p.organization_id AND m.status='active' AND m.end_date IS NULL;
   IF team_count>1 THEN RAISE EXCEPTION 'Choose a team to change this jersey' USING ERRCODE='PT409'; END IF;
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
  old_fields:=old_fields||jsonb_build_object(k,CASE WHEN k='jersey' AND team_count=1 THEN to_jsonb(effective_jersey) ELSE to_jsonb(p)->k END);
 END LOOP;
 IF old_fields<>p_expected THEN RAISE EXCEPTION 'Profile changed' USING ERRCODE='PT409'; END IF;
 UPDATE public.players SET preferred_name=coalesce(p_fields->>'preferred_name',preferred_name),
 jersey=CASE WHEN team_count=1 AND effective_jersey=p_fields->>'jersey' THEN jersey
             ELSE coalesce(p_fields->>'jersey',jersey) END,
 position=coalesce(p_fields->>'position',position),throws=coalesce(p_fields->>'throws',throws),bats=coalesce(p_fields->>'bats',bats),
 given_names=coalesce(p_fields->>'given_names',given_names),last_name=coalesce(p_fields->>'last_name',last_name),
 dob=coalesce((p_fields->>'dob')::date,dob),hkll_reg_no=coalesce(p_fields->>'hkll_reg_no',hkll_reg_no) WHERE id=p.id;
 IF team_count=1 THEN
   -- The desired jersey can equal the profile seed even when the assignment differs.
   UPDATE public.player_team_memberships SET jersey=p_fields->>'jersey'
   WHERE player_id=p.id AND organization_id=p.organization_id AND status='active' AND end_date IS NULL
     AND jersey IS DISTINCT FROM p_fields->>'jersey';
 END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN registration THEN 'registration_changed' ELSE 'baseball_profile_changed' END,p.organization_id,p.id,p_case,p_reason) RETURNING id INTO eid;
 -- Only baseball fields have an additional historical copy. Keep legal identity out of ordinary audit projections.
 IF NOT registration THEN INSERT INTO sdl_rbac_v5.profile_revisions VALUES(eid,old_fields,p_fields); END IF;
END;
$function$;

COMMIT;
