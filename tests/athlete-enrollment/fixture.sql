-- Synthetic additions to tests/platform-admin/baseline.sql.
CREATE TABLE public.athletes(id uuid PRIMARY KEY DEFAULT gen_random_uuid());
ALTER TABLE public.players ADD PRIMARY KEY (id), ADD UNIQUE (id,organization_id),
  ADD FOREIGN KEY (athlete_id) REFERENCES public.athletes,
  ADD FOREIGN KEY (organization_id) REFERENCES public.organizations,
  ADD COLUMN preferred_name text NOT NULL, ADD COLUMN name text,
  ADD COLUMN jersey text NOT NULL CHECK (jersey ~ '^[0-9]{1,2}$'),
  ADD COLUMN position text, ADD COLUMN throws text, ADD COLUMN bats text,
  ADD COLUMN private_note text, ADD COLUMN given_names text, ADD COLUMN last_name text,
  ADD COLUMN dob date, ADD COLUMN hkll_reg_no text;
CREATE UNIQUE INDEX players_jersey_normalized_key ON public.players ((jersey::integer));
ALTER TABLE public.player_team_memberships
  ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD FOREIGN KEY (player_id,organization_id) REFERENCES public.players(id,organization_id),
  ADD FOREIGN KEY (team_id,organization_id) REFERENCES public.teams(id,organization_id);
CREATE UNIQUE INDEX ptm_one_current_membership_idx ON public.player_team_memberships(player_id,team_id) WHERE end_date IS NULL;
ALTER TABLE public.sdl_club_enrollments
  ADD COLUMN id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ADD COLUMN generation uuid NOT NULL DEFAULT gen_random_uuid(),
  ALTER COLUMN status SET DEFAULT 'active', ALTER COLUMN started_at SET DEFAULT now(),
  ADD COLUMN recording_storage_authorized boolean NOT NULL DEFAULT false;
CREATE UNIQUE INDEX one_active_club ON public.sdl_club_enrollments(athlete_id,organization_id) WHERE status = 'active';
ALTER TABLE public.athlete_guardians ADD PRIMARY KEY (athlete_id,user_id);
ALTER TABLE public.team_memberships ADD COLUMN created_at timestamptz;
CREATE TABLE sdl_rbac_v5.transfers(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),player_id uuid NOT NULL REFERENCES public.players(id),
 source_team uuid NOT NULL REFERENCES public.teams(id),source_membership uuid NOT NULL,
 destination_team uuid NOT NULL REFERENCES public.teams(id),enrollment uuid NOT NULL REFERENCES public.sdl_club_enrollments(id),
 generation uuid NOT NULL,requested_by uuid NOT NULL REFERENCES public.profiles(id),
 guardian uuid REFERENCES public.profiles(id),destination_approver uuid REFERENCES public.profiles(id),
 completed_at timestamptz,expires_at timestamptz NOT NULL DEFAULT now()+interval '7 days',
 CHECK(source_team<>destination_team));
CREATE TABLE public.sdl_statistic_consents(id uuid PRIMARY KEY DEFAULT gen_random_uuid(), share_roster boolean);
CREATE TABLE public.sdl_pilot_events(
  event_order bigint GENERATED ALWAYS AS IDENTITY, player_id uuid, action text, target uuid, details jsonb
);
CREATE TABLE sdl_rbac_v5.profile_revisions(event_id bigint, previous jsonb, replacement jsonb);
-- Clubhouse lifecycle plumbing for definition checks and jersey audit assertions.
CREATE FUNCTION public.sdl_004_pilot_audit(uuid,uuid,text,uuid,jsonb) RETURNS void LANGUAGE sql AS
$$ INSERT INTO public.sdl_pilot_events(player_id,action,target,details) VALUES ($1,$3,$4,$5) $$;

-- Reviewed staging RBAC and registration bodies. Real Auth is represented by fixture sessions.
CREATE OR REPLACE FUNCTION sdl_rbac_v5.has_player_role(p_player uuid, p_role text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.active_actor() AND EXISTS (
 SELECT 1 FROM public.players p WHERE p.id=p_player AND (
   (p_role='platform_admin' AND sdl_rbac_v5.is_platform_admin())
   OR (p_role='guardian' AND EXISTS (
     SELECT 1 FROM public.athlete_guardians ag
     WHERE ag.athlete_id=p.athlete_id AND ag.user_id=(SELECT auth.uid())
       AND ag.status='verified'))
   OR (p_role IN ('club_admin','manager','coach')
     AND EXISTS (SELECT 1 FROM public.sdl_club_enrollments e
       JOIN public.organizations o ON o.id=e.organization_id
       WHERE e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id
         AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now()
         AND o.status='active')
     AND (
       (p_role='club_admin' AND sdl_rbac_v5.is_club_admin(p.organization_id))
       OR (p_role IN ('manager','coach') AND EXISTS (
         SELECT 1 FROM public.player_team_memberships pm
         JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=pm.organization_id
         WHERE pm.player_id=p.id AND pm.organization_id=p.organization_id
           AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE
           AND sdl_rbac_v5.has_team_staff_role(t.id,p_role)
       ))
     )
   )
 ));
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_guardian_athlete(p_user uuid, p_athlete uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT p_user IS NOT NULL AND EXISTS(SELECT 1 FROM public.athlete_guardians g JOIN public.profiles pr ON pr.id=g.user_id
 WHERE g.user_id=p_user AND g.athlete_id=p_athlete AND g.status='verified' AND pr.status='active');
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_parent_team_transfer()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NEW.status='active' AND NEW.end_date IS NULL AND NEW.start_date<=CURRENT_DATE THEN
 INSERT INTO public.team_memberships(team_id,user_id,role,status,created_at,updated_at)
 SELECT DISTINCT NEW.team_id,ag.user_id,'parent','active',now(),now()
 FROM public.players p JOIN public.athlete_guardians ag ON ag.athlete_id=p.athlete_id AND ag.status='verified'
 JOIN public.profiles pr ON pr.id=ag.user_id AND pr.status='active'
 JOIN public.teams t ON t.id=NEW.team_id AND t.organization_id=NEW.organization_id AND t.status='active'
 WHERE p.id=NEW.player_id AND p.organization_id=NEW.organization_id AND public.sdl_004_statistics_enrollment(p.id) IS NOT NULL
 AND NOT EXISTS(SELECT 1 FROM public.team_memberships tm WHERE tm.team_id=NEW.team_id AND tm.user_id=ag.user_id) ON CONFLICT DO NOTHING;
 END IF;RETURN NEW;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_statistics_enrollment(p_player uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT e.id FROM public.players p JOIN public.sdl_club_enrollments e
 ON e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id
 JOIN public.organizations o ON o.id=p.organization_id AND o.status='active'
 WHERE p.id=p_player AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now();
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_register_player(p_team uuid, p_name text, p_jersey text, p_request uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE org uuid; athlete uuid; player uuid; prior sdl_rbac_v5.events;
BEGIN
 IF NOT sdl_rbac_v5.team_role_gate(p_team,'manage_roster') THEN RAISE EXCEPTION 'Roster access denied' USING ERRCODE='42501'; END IF;
 IF p_request IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120
 OR p_jersey IS NULL OR btrim(p_jersey) !~ '^[0-9]{1,2}$' THEN RAISE EXCEPTION 'Invalid registration'; END IF;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team;
 PERFORM 1 FROM public.organizations WHERE id=org FOR UPDATE;
 IF NOT sdl_rbac_v5.team_role_gate(p_team,'manage_roster') THEN RAISE EXCEPTION 'Roster access denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text||p_request::text,0));
 SELECT * INTO prior FROM sdl_rbac_v5.events WHERE actor=auth.uid() AND action='player_registered' AND target_id=p_request;
 IF FOUND THEN
   IF prior.team_id IS DISTINCT FROM p_team OR NOT EXISTS(SELECT 1 FROM public.players
      WHERE id=prior.player_id AND preferred_name=btrim(p_name) AND jersey=btrim(p_jersey))
   THEN RAISE EXCEPTION 'Registration conflict' USING ERRCODE='PT409'; END IF;
   RETURN prior.player_id;
 END IF;
 INSERT INTO public.athletes DEFAULT VALUES RETURNING id INTO athlete;
 INSERT INTO public.players(athlete_id,organization_id,preferred_name,jersey)
 VALUES(athlete,org,btrim(p_name),btrim(p_jersey)) RETURNING id INTO player;
 INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status)
 VALUES(player,p_team,org,CURRENT_DATE,'active');
 INSERT INTO public.sdl_club_enrollments(athlete_id,organization_id) VALUES(athlete,org);
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,player_id,target_id,reason)
 VALUES(auth.uid(),'player_registered',org,p_team,player,p_request,p_reason);
 RETURN player;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_request_transfer(p_player uuid, p_from uuid, p_to uuid, p_reason text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE request_id uuid; org uuid; dest uuid; membership uuid; e public.sdl_club_enrollments;
BEGIN
 SELECT organization_id INTO org FROM public.teams WHERE id=p_from AND status='active';
 SELECT organization_id INTO dest FROM public.teams WHERE id=p_to AND status='active';
 SELECT pm.id INTO membership FROM public.player_team_memberships pm JOIN public.players p ON p.id=pm.player_id AND p.organization_id=pm.organization_id
 WHERE p.id=p_player AND pm.team_id=p_from AND pm.organization_id=org AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE FOR SHARE OF pm;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p_player) FOR SHARE;
 IF e.id IS NULL OR membership IS NULL OR p_from=p_to OR dest IS NULL OR NOT sdl_rbac_v5.team_role_gate(p_from,'manage_roster')
 OR (org<>dest AND NOT sdl_rbac_v5.is_club_admin(org)) THEN RAISE EXCEPTION 'Transfer denied' USING ERRCODE='42501'; END IF;
 INSERT INTO sdl_rbac_v5.transfers(player_id,source_team,source_membership,destination_team,enrollment,generation,requested_by)
 VALUES(p_player,p_from,membership,p_to,e.id,e.generation,auth.uid()) RETURNING id INTO request_id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,player_id,target_id,reason)
 VALUES(auth.uid(),'transfer_requested',org,p_from,p_player,request_id,p_reason);
 RETURN request_id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_set_roster(p_player uuid, p_team uuid, p_add boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players; org uuid;
BEGIN
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team;
 PERFORM 1 FROM public.organizations WHERE id=org FOR UPDATE;
 SELECT * INTO p FROM public.players WHERE id=p_player AND organization_id=org FOR UPDATE;
 IF p.id IS NULL OR NOT sdl_rbac_v5.team_role_gate(p_team,'manage_roster') OR public.sdl_004_statistics_enrollment(p.id) IS NULL
 THEN RAISE EXCEPTION 'Roster access denied' USING ERRCODE='42501'; END IF;
 IF p_add THEN
   IF NOT sdl_rbac_v5.is_club_admin(org) AND EXISTS(SELECT 1 FROM public.player_team_memberships
     WHERE player_id=p.id AND team_id<>p_team AND end_date IS NULL AND status='active') THEN
     RAISE EXCEPTION 'Transfer approval required' USING ERRCODE='42501'; END IF;
   INSERT INTO public.player_team_memberships(player_id,organization_id,team_id,start_date,status)
   VALUES(p.id,org,p_team,CURRENT_DATE,'active');
 ELSIF p_add=false THEN
   UPDATE public.player_team_memberships SET status='inactive',end_date=CURRENT_DATE
   WHERE player_id=p.id AND organization_id=org AND team_id=p_team AND status='active' AND end_date IS NULL AND start_date<=CURRENT_DATE;
   IF NOT FOUND THEN RAISE EXCEPTION 'Roster changed' USING ERRCODE='PT409'; END IF;
 ELSE RAISE EXCEPTION 'Explicit decision required' USING ERRCODE='22023'; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,organization_id,team_id,player_id,action,reason)
 VALUES(auth.uid(),org,p_team,p.id,CASE WHEN p_add THEN 'roster_added' ELSE 'roster_ended' END,p_reason);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Roster changed' USING ERRCODE='PT409';
END;
$function$;
CREATE TRIGGER fixture_parent_transfer AFTER INSERT OR UPDATE OF player_id, team_id, organization_id, status, start_date, end_date
ON public.player_team_memberships FOR EACH ROW EXECUTE FUNCTION public.sdl_004_pilot_parent_team_transfer();

ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
CREATE POLICY fixture_club_player_read ON public.players FOR SELECT TO authenticated
USING (sdl_rbac_v5.is_club_admin(organization_id));
GRANT USAGE ON SCHEMA sdl_rbac_v5, auth TO authenticated;
GRANT SELECT ON public.players TO authenticated;
GRANT SELECT ON public.organizations, public.organization_memberships, public.profiles, auth.sessions TO authenticated;
CREATE FUNCTION public.sdl_004_coach_for(uuid,uuid) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT $1=auth.uid() AND sdl_rbac_v5.has_player_role($2,'coach') $$;
CREATE FUNCTION public.sdl_004_pilot_can_measure(uuid) RETURNS boolean LANGUAGE sql STABLE AS
$$ SELECT sdl_rbac_v5.has_player_role($1,'coach') OR sdl_rbac_v5.has_player_role($1,'guardian') $$;

GRANT EXECUTE ON FUNCTION public.sdl_v5_register_player(uuid,text,text,uuid,text),
 public.sdl_v5_request_transfer(uuid,uuid,uuid,text), public.sdl_v5_set_roster(uuid,uuid,boolean,text) TO authenticated;

-- Minimal publication rows for the reviewed staging assignment-revocation trigger.
CREATE TABLE sdl_rbac_v5.media_team_publications(
  media_id uuid, assignment_id uuid, team_id uuid, revoked_at timestamptz
);
CREATE FUNCTION sdl_rbac_v5.revoke_media_on_assignment_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 IF TG_OP='UPDATE' AND ROW(OLD.id,OLD.player_id,OLD.team_id,OLD.organization_id,OLD.status,OLD.start_date,OLD.end_date)
 IS NOT DISTINCT FROM ROW(NEW.id,NEW.player_id,NEW.team_id,NEW.organization_id,NEW.status,NEW.start_date,NEW.end_date) THEN RETURN NEW; END IF;
 WITH changed AS(UPDATE sdl_rbac_v5.media_team_publications SET revoked_at=clock_timestamp()
 WHERE assignment_id=OLD.id AND revoked_at IS NULL RETURNING media_id,team_id)
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 SELECT auth.uid(),'media_publication_revoked',OLD.organization_id,OLD.player_id,media_id,'Roster assignment changed' FROM changed;
 IF TG_OP='DELETE' THEN RETURN OLD; END IF; RETURN NEW;
END $$;
CREATE TRIGGER fixture_assignment_media
  BEFORE DELETE OR UPDATE OF id, player_id, team_id, organization_id, status, start_date, end_date
  ON public.player_team_memberships FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.revoke_media_on_assignment_change();
