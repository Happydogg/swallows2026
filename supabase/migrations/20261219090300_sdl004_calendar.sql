-- Calendar v1. Prerequisite: staged SDL v5 discovery/session helpers and PA-02/03 ledger.
BEGIN;
DO $$
BEGIN
  IF to_regprocedure('sdl_rbac_v5.active_actor()') IS NULL
     OR to_regprocedure('sdl_rbac_v5.discovery_team_roles()') IS NULL
     OR to_regprocedure('public.sdl_v5_team_settings(uuid,text,boolean,text,uuid)') IS NULL THEN
    RAISE EXCEPTION 'Reconcile Calendar SDL v5 authorization dependencies';
  END IF;
END $$;
CREATE SCHEMA sdl_calendar;
REVOKE ALL ON SCHEMA sdl_calendar FROM PUBLIC, anon, authenticated, service_role;

CREATE TABLE sdl_calendar.bindings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  team_id uuid NOT NULL UNIQUE REFERENCES public.teams(id) ON DELETE CASCADE,
  provider_calendar text NOT NULL CHECK (length(provider_calendar) BETWEEN 1 AND 1024),
  event_namespace uuid NOT NULL DEFAULT gen_random_uuid(),
  label text NOT NULL CHECK (length(btrim(label)) BETWEEN 1 AND 120),
  approved boolean NOT NULL DEFAULT false,
  UNIQUE (team_id, id)
);
CREATE TABLE sdl_calendar.connections (
  team_id uuid PRIMARY KEY REFERENCES public.teams(id) ON DELETE CASCADE,
  binding_id uuid,
  version bigint NOT NULL DEFAULT 0 CHECK (version >= 0),
  generation uuid,
  last_attempt timestamptz,
  last_success timestamptz,
  coverage_end timestamptz,
  last_manual timestamptz,
  last_slot timestamptz,
  failure text CHECK (failure IN ('temporary','source_lost','invalid')),
  FOREIGN KEY (team_id, binding_id) REFERENCES sdl_calendar.bindings(team_id, id)
);
CREATE TABLE sdl_calendar.events (
  team_id uuid NOT NULL REFERENCES sdl_calendar.connections(team_id) ON DELETE CASCADE,
  id uuid NOT NULL,
  source_id text NOT NULL CHECK (length(source_id) BETWEEN 1 AND 1024),
  title text NOT NULL CHECK (length(title) BETWEEN 1 AND 240),
  location text CHECK (length(location) <= 300),
  kind text CHECK (length(kind) <= 40),
  sort_at timestamptz NOT NULL,
  ends_at_sort timestamptz NOT NULL CHECK (isfinite(sort_at) AND isfinite(ends_at_sort) AND ends_at_sort > sort_at),
  all_day boolean NOT NULL,
  starts_at timestamptz,
  ends_at timestamptz,
  start_date date,
  end_date date,
  CHECK ((all_day AND starts_at IS NULL AND ends_at IS NULL AND start_date IS NOT NULL AND end_date > start_date AND end_date IS NOT NULL)
      OR (NOT all_day AND start_date IS NULL AND end_date IS NULL AND starts_at IS NOT NULL AND ends_at > starts_at AND ends_at IS NOT NULL)),
  PRIMARY KEY (team_id, source_id),
  UNIQUE (team_id, id)
);
CREATE INDEX calendar_event_order ON sdl_calendar.events(team_id, sort_at, id);

CREATE TABLE sdl_calendar.jobs (
  team_id uuid PRIMARY KEY REFERENCES sdl_calendar.connections(team_id) ON DELETE CASCADE,
  version bigint NOT NULL,
  actor uuid,
  session_id uuid,
  CHECK ((actor IS NULL) = (session_id IS NULL)),
  available_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 3),
  lease uuid,
  lease_expires timestamptz,
  CHECK ((lease IS NULL) = (lease_expires IS NULL))
);
CREATE INDEX calendar_job_available ON sdl_calendar.jobs(available_at, team_id);

-- Calendar-specific audit and mutation replay. Raw provider data and bearer tokens
-- are excluded. Retention of completed request records is an operator decision.
CREATE TABLE sdl_calendar.requests (
  actor uuid NOT NULL,
  request_id uuid NOT NULL,
  team_id uuid NOT NULL REFERENCES public.teams(id) ON DELETE CASCADE,
  action text NOT NULL CHECK (action IN ('configure','refresh')),
  args jsonb NOT NULL,
  response jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor, request_id)
);
CREATE INDEX calendar_request_team ON sdl_calendar.requests(team_id);

ALTER TABLE sdl_calendar.bindings ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_calendar.connections ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_calendar.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_calendar.jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_calendar.requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON ALL TABLES IN SCHEMA sdl_calendar FROM PUBLIC, anon, authenticated, service_role;

CREATE FUNCTION sdl_calendar.require_actor()
RETURNS void LANGUAGE plpgsql STABLE SET search_path = '' AS $$
BEGIN
  IF NOT sdl_rbac_v5.active_actor() THEN
    RAISE EXCEPTION 'Active session required' USING ERRCODE = 'PT401';
  END IF;
END $$;

CREATE FUNCTION sdl_calendar.allowed(p_manage boolean)
RETURNS TABLE(team_id uuid) LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT DISTINCT r.team_id FROM sdl_rbac_v5.discovery_team_roles() r
  WHERE r.scope_role IN ('club_admin','manager')
     OR (NOT p_manage AND r.scope_role IN ('coach','guardian'));
$$;

CREATE FUNCTION sdl_calendar.require_team(p_team uuid, p_manage boolean, p_lock boolean DEFAULT false)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  PERFORM sdl_calendar.require_actor();
  IF NOT EXISTS (SELECT 1 FROM sdl_calendar.allowed(p_manage) a WHERE a.team_id = p_team) THEN
    RAISE EXCEPTION 'Calendar team access denied' USING ERRCODE = '42501';
  END IF;
  IF p_lock THEN
    PERFORM 1 FROM public.teams WHERE id = p_team AND status = 'active' FOR UPDATE;
    IF NOT FOUND OR NOT EXISTS (SELECT 1 FROM sdl_calendar.allowed(p_manage) a WHERE a.team_id = p_team) THEN
      RAISE EXCEPTION 'Calendar team access denied' USING ERRCODE = '42501';
    END IF;
  END IF;
END $$;

CREATE FUNCTION sdl_calendar.team_summary(p_teams uuid[])
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT coalesce(jsonb_agg(jsonb_build_object(
    'teamId', t.id, 'teamName', t.name, 'lastSuccessfulAt', c.last_success,
    'coverageEnd', c.coverage_end, 'refreshInProgress', j.team_id IS NOT NULL,
    'state', CASE
      WHEN c.team_id IS NULL THEN 'not_configured'
      WHEN c.binding_id IS NULL OR b.approved IS NOT TRUE THEN 'disconnected'
      WHEN c.failure = 'source_lost' THEN 'unavailable'
      WHEN c.last_success IS NULL THEN CASE WHEN j.team_id IS NOT NULL THEN 'syncing' ELSE 'unavailable' END
      WHEN c.last_success <= now() - interval '24 hours' OR c.coverage_end <= now() THEN 'unavailable'
      WHEN c.failure IS NOT NULL OR c.last_success <= now() - interval '9 hours' THEN 'stale'
      ELSE 'ready' END
  ) ORDER BY t.name, t.id), '[]'::jsonb)
  FROM public.teams t LEFT JOIN sdl_calendar.connections c ON c.team_id = t.id
  LEFT JOIN sdl_calendar.bindings b ON b.id = c.binding_id
  LEFT JOIN sdl_calendar.jobs j ON j.team_id = t.id AND j.version = c.version
  WHERE t.id = ANY(p_teams);
$$;

CREATE FUNCTION sdl_calendar.visible_events(p_teams uuid[])
RETURNS TABLE(team_id uuid, id uuid, sort_at timestamptz, event jsonb)
LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT e.team_id, e.id, e.sort_at, jsonb_build_object(
    'id', e.id, 'teamId', e.team_id, 'title', e.title, 'location', e.location,
    'kind', e.kind, 'allDay', e.all_day, 'sourceTimeZone', 'Asia/Hong_Kong',
    'startsAt', e.starts_at, 'endsAt', e.ends_at,
    'startDate', e.start_date, 'endDateExclusive', e.end_date
  )
  FROM sdl_calendar.events e JOIN sdl_calendar.connections c USING (team_id)
  JOIN sdl_calendar.bindings b ON b.id = c.binding_id AND b.approved
  JOIN public.teams t ON t.id = e.team_id AND t.status = 'active'
  JOIN public.organizations o ON o.id = t.organization_id AND o.status = 'active'
  WHERE e.team_id = ANY(p_teams) AND c.generation IS NOT NULL
    AND c.failure IS DISTINCT FROM 'source_lost'
    AND c.last_success > now() - interval '24 hours'
    AND c.coverage_end > now() AND e.sort_at < c.coverage_end AND e.ends_at_sort > now();
$$;

CREATE FUNCTION sdl_calendar.envelope(p_teams uuid[], p_events jsonb, p_cursor text)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT jsonb_build_object('schemaVersion',1,'serverTime',now(),
    'teams',sdl_calendar.team_summary(p_teams),'events',p_events,'nextCursor',p_cursor);
$$;

CREATE FUNCTION public.sdl_calendar_home(p_team_ids uuid[] DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE teams uuid[]; items jsonb;
BEGIN
  PERFORM sdl_calendar.require_actor();
  IF array_ndims(p_team_ids) > 1 OR cardinality(p_team_ids) > 50 THEN
    RAISE EXCEPTION 'Invalid Calendar team list' USING ERRCODE = 'PT400';
  END IF;
  IF array_position(p_team_ids, NULL) IS NOT NULL THEN
    RAISE EXCEPTION 'Invalid Calendar team list' USING ERRCODE = 'PT400';
  END IF;
  SELECT coalesce(array_agg(team_id), '{}'::uuid[]) INTO teams
  FROM (SELECT team_id FROM sdl_calendar.allowed(false)
        WHERE p_team_ids IS NULL OR team_id = ANY(p_team_ids) LIMIT 501) a;
  IF cardinality(teams) > 500 THEN RAISE EXCEPTION 'Calendar team scope exceeds limit' USING ERRCODE = 'PT400'; END IF;
  IF NOT coalesce(teams @> p_team_ids, true) THEN
    RAISE EXCEPTION 'Calendar team access denied' USING ERRCODE = '42501';
  END IF;
  SELECT coalesce(jsonb_agg(x.event ORDER BY x.sort_at,x.team_id,x.id), '[]'::jsonb) INTO items
  FROM (
    SELECT v.* FROM unnest(teams) AS selected(team_id)
    CROSS JOIN LATERAL (
      SELECT * FROM sdl_calendar.visible_events(ARRAY[selected.team_id]) ORDER BY sort_at,id LIMIT 3
    ) v ORDER BY v.sort_at,v.team_id,v.id LIMIT 3
  ) x;
  RETURN sdl_calendar.envelope(teams,items,NULL);
END $$;

CREATE FUNCTION public.sdl_calendar_team(p_team uuid, p_cursor text DEFAULT NULL, p_limit integer DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = '' AS $$
DECLARE gen uuid; cursor_data jsonb; after_at timestamptz; after_id uuid;
        last_at timestamptz; last_id uuid; items jsonb; next_cursor text; more boolean;
BEGIN
  PERFORM sdl_calendar.require_team(p_team,false);
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Invalid Calendar page size' USING ERRCODE = 'PT400';
  END IF;
  SELECT generation INTO gen FROM sdl_calendar.connections WHERE team_id = p_team;
  IF p_cursor IS NOT NULL THEN
    BEGIN
      IF length(p_cursor) > 400 THEN RAISE data_exception; END IF;
      cursor_data := convert_from(decode(p_cursor,'base64'),'UTF8')::jsonb;
      after_at := (cursor_data->>2)::timestamptz;
      after_id := (cursor_data->>3)::uuid;
      IF jsonb_array_length(cursor_data) <> 4 OR cursor_data->>0 IS DISTINCT FROM p_team::text
         OR after_at IS NULL OR NOT isfinite(after_at) OR after_id IS NULL THEN RAISE data_exception; END IF;
    EXCEPTION WHEN data_exception THEN
      RAISE EXCEPTION 'Invalid Calendar cursor' USING ERRCODE = 'PT400';
    END;
    IF gen IS NULL OR cursor_data->>1 IS DISTINCT FROM gen::text THEN
      RAISE EXCEPTION 'Calendar snapshot replaced' USING ERRCODE = 'PT409';
    END IF;
  END IF;
  WITH page AS MATERIALIZED (
    SELECT v.* FROM sdl_calendar.visible_events(ARRAY[p_team]) v
    WHERE after_id IS NULL OR (v.sort_at,v.id) > (after_at,after_id)
    ORDER BY v.sort_at,v.id LIMIT p_limit + 1
  ), shown AS (SELECT * FROM page ORDER BY sort_at,id LIMIT p_limit)
  SELECT coalesce((SELECT jsonb_agg(event ORDER BY sort_at,id) FROM shown),'[]'::jsonb),
    (SELECT sort_at FROM shown ORDER BY sort_at DESC,id DESC LIMIT 1),
    (SELECT id FROM shown ORDER BY sort_at DESC,id DESC LIMIT 1),
    (SELECT count(*) > p_limit FROM page)
  INTO items,last_at,last_id,more;
  IF more THEN
    next_cursor := replace(encode(convert_to(jsonb_build_array(p_team,gen,last_at,last_id)::text,'UTF8'),'base64'), E'\n','');
  END IF;
  RETURN sdl_calendar.envelope(ARRAY[p_team],items,next_cursor);
END $$;

CREATE FUNCTION sdl_calendar.settings(p_team uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path = '' AS $$
  SELECT sdl_calendar.envelope(ARRAY[p_team],'[]'::jsonb,NULL) || jsonb_build_object(
    'version', coalesce(c.version,0)::text, 'bindingId', c.binding_id, 'lastAttemptAt', c.last_attempt,
    'lastSuccessfulAt', c.last_success, 'cooldownSeconds', 300,
    'retryAt', CASE WHEN c.last_manual + interval '5 minutes' > now() THEN c.last_manual + interval '5 minutes' END,
    'bindingChoices', coalesce((SELECT jsonb_agg(jsonb_build_object('id',b.id,'label',b.label))
         FROM sdl_calendar.bindings b WHERE b.team_id = p_team AND b.approved),'[]'::jsonb)
  ) FROM (VALUES (p_team)) t(id) LEFT JOIN sdl_calendar.connections c ON c.team_id=t.id;
$$;

CREATE FUNCTION public.sdl_calendar_settings(p_team uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM sdl_calendar.require_team(p_team,true);
  RETURN sdl_calendar.settings(p_team);
END $$;

CREATE FUNCTION sdl_calendar.replay(p_team uuid, p_request uuid, p_action text, p_args jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE prior sdl_calendar.requests;
BEGIN
  IF p_request IS NULL THEN RAISE EXCEPTION 'Calendar request ID required' USING ERRCODE='PT400'; END IF;
  SELECT * INTO prior FROM sdl_calendar.requests WHERE actor=auth.uid() AND request_id=p_request;
  IF NOT FOUND THEN RETURN NULL; END IF;
  IF (prior.team_id,prior.action,prior.args) IS DISTINCT FROM (p_team,p_action,p_args) THEN
    RAISE EXCEPTION 'Calendar request ID already used' USING ERRCODE='PT409';
  END IF;
  RETURN prior.response;
END $$;

CREATE FUNCTION sdl_calendar.remember(p_team uuid, p_request uuid, p_action text, p_args jsonb, p_result jsonb)
RETURNS jsonb LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  INSERT INTO sdl_calendar.requests(actor,request_id,team_id,action,args,response)
    VALUES(auth.uid(),p_request,p_team,p_action,p_args,p_result);
  RETURN p_result;
EXCEPTION WHEN unique_violation THEN
  RAISE EXCEPTION 'Calendar request ID already used' USING ERRCODE='PT409';
END $$;

CREATE FUNCTION public.sdl_calendar_configure(p_team uuid,p_binding uuid,p_expected_version bigint,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE args jsonb := jsonb_build_array(p_binding,p_expected_version); result jsonb; conn sdl_calendar.connections;
BEGIN
  PERFORM sdl_calendar.require_team(p_team,true,true);
  result := sdl_calendar.replay(p_team,p_request_id,'configure',args);
  IF result IS NOT NULL THEN RETURN result; END IF;
  IF p_binding IS NOT NULL THEN
    PERFORM 1 FROM sdl_calendar.bindings WHERE id=p_binding AND team_id=p_team AND approved FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Calendar binding unavailable' USING ERRCODE='42501'; END IF;
  END IF;
  SELECT * INTO conn FROM sdl_calendar.connections WHERE team_id=p_team FOR UPDATE;
  IF p_expected_version IS DISTINCT FROM coalesce(conn.version,0) THEN
    RAISE EXCEPTION 'Calendar settings version changed' USING ERRCODE='PT409';
  END IF;
  IF conn.version IS NULL OR conn.binding_id IS DISTINCT FROM p_binding THEN
    INSERT INTO sdl_calendar.connections(team_id,binding_id,version) VALUES(p_team,p_binding,1)
    ON CONFLICT(team_id) DO UPDATE SET binding_id=excluded.binding_id,version=sdl_calendar.connections.version+1,
      generation=NULL,last_attempt=NULL,last_success=NULL,coverage_end=NULL,last_manual=NULL,last_slot=NULL,failure=NULL
    RETURNING * INTO conn;
    DELETE FROM sdl_calendar.jobs WHERE team_id=p_team;
    DELETE FROM sdl_calendar.events WHERE team_id=p_team;
    IF p_binding IS NOT NULL THEN
      INSERT INTO sdl_calendar.jobs(team_id,version,actor,session_id)
        VALUES(p_team,conn.version,auth.uid(),(auth.jwt()->>'session_id')::uuid);
    END IF;
  END IF;
  RETURN sdl_calendar.remember(p_team,p_request_id,'configure',args,sdl_calendar.settings(p_team));
END $$;

CREATE FUNCTION public.sdl_calendar_refresh(p_team uuid,p_request_id uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE result jsonb; conn sdl_calendar.connections;
BEGIN
  PERFORM sdl_calendar.require_team(p_team,true,true);
  result := sdl_calendar.replay(p_team,p_request_id,'refresh','[]');
  IF result IS NOT NULL THEN RETURN result; END IF;
  SELECT * INTO conn FROM sdl_calendar.connections WHERE team_id=p_team FOR UPDATE;
  IF conn.binding_id IS NULL OR NOT EXISTS (SELECT 1 FROM sdl_calendar.bindings WHERE id=conn.binding_id AND approved) THEN
    RAISE EXCEPTION 'Calendar is disconnected' USING ERRCODE='PT409';
  END IF;
  IF conn.last_manual > now() - interval '5 minutes' THEN
    RAISE EXCEPTION 'Calendar refresh cooldown' USING ERRCODE='PT429',
      DETAIL=jsonb_build_object('retryAt',conn.last_manual+interval '5 minutes')::text;
  END IF;
  INSERT INTO sdl_calendar.jobs(team_id,version,actor,session_id)
    VALUES(p_team,conn.version,auth.uid(),(auth.jwt()->>'session_id')::uuid)
    ON CONFLICT(team_id) DO NOTHING;
  UPDATE sdl_calendar.connections SET last_manual=now() WHERE team_id=p_team;
  RETURN sdl_calendar.remember(p_team,p_request_id,'refresh','[]',sdl_calendar.settings(p_team));
END $$;

-- Preserve the session boundary on manual work after the RPC transaction ends.
CREATE FUNCTION sdl_calendar.job_actor_allowed(p_job sdl_calendar.jobs)
RETURNS boolean LANGUAGE plpgsql SET search_path = '' AS $$
DECLARE saved text := current_setting('request.jwt.claims',true);
        saved_claim text := current_setting('request.jwt.claim',true);
        saved_sub text := current_setting('request.jwt.claim.sub',true);
        claims text; allowed boolean;
BEGIN
  IF p_job.actor IS NULL THEN RETURN true; END IF;
  claims := jsonb_build_object('sub',p_job.actor,'session_id',p_job.session_id)::text;
  PERFORM set_config('request.jwt.claims',claims,true);
  PERFORM set_config('request.jwt.claim','',true);
  PERFORM set_config('request.jwt.claim.sub','',true);
  SELECT EXISTS (SELECT 1 FROM sdl_calendar.allowed(true) a WHERE a.team_id=p_job.team_id) INTO allowed;
  PERFORM set_config('request.jwt.claims',coalesce(saved,'{}'),true);
  PERFORM set_config('request.jwt.claim',coalesce(saved_claim,''),true);
  PERFORM set_config('request.jwt.claim.sub',coalesce(saved_sub,''),true);
  RETURN allowed;
END $$;

CREATE FUNCTION sdl_calendar.disconnect(p_team uuid)
RETURNS void LANGUAGE plpgsql SET search_path = '' AS $$
BEGIN
  UPDATE sdl_calendar.connections SET binding_id=NULL,version=version+1,generation=NULL,
    last_attempt=NULL,last_success=NULL,coverage_end=NULL,last_manual=NULL,last_slot=NULL,failure=NULL
    WHERE team_id=p_team AND binding_id IS NOT NULL;
  DELETE FROM sdl_calendar.jobs WHERE team_id=p_team;
  DELETE FROM sdl_calendar.events WHERE team_id=p_team;
END $$;

CREATE FUNCTION sdl_calendar.archive_team()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  PERFORM sdl_calendar.disconnect(NEW.id);
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_calendar_archive_team AFTER UPDATE OF status ON public.teams
  FOR EACH ROW WHEN (OLD.status='active' AND NEW.status IS DISTINCT FROM 'active')
  EXECUTE FUNCTION sdl_calendar.archive_team();

CREATE FUNCTION sdl_calendar.binding_changed()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
BEGIN
  IF (OLD.id,OLD.team_id,OLD.provider_calendar,OLD.event_namespace)
     IS DISTINCT FROM (NEW.id,NEW.team_id,NEW.provider_calendar,NEW.event_namespace) THEN
    RAISE EXCEPTION 'Calendar binding identity is immutable' USING ERRCODE='PT409';
  END IF;
  IF OLD.approved AND NOT NEW.approved THEN PERFORM sdl_calendar.disconnect(OLD.team_id); END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER sdl_calendar_binding_changed BEFORE UPDATE ON sdl_calendar.bindings
  FOR EACH ROW EXECUTE FUNCTION sdl_calendar.binding_changed();

-- These job RPCs are a separate, service-role-only transport. The five
-- authenticated RPCs never return a provider identifier or job credential.
CREATE FUNCTION public.sdl_calendar_job_schedule(p_slot timestamptz)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE conn sdl_calendar.connections; count_enqueued integer := 0;
BEGIN
  IF p_slot IS NULL OR p_slot > now() OR p_slot < now()-interval '15 minutes'
     OR date_trunc('hour',p_slot AT TIME ZONE 'UTC') <> p_slot AT TIME ZONE 'UTC'
     OR extract(hour FROM p_slot AT TIME ZONE 'UTC') NOT IN (6,14,22) THEN
    RAISE EXCEPTION 'Invalid Calendar schedule slot' USING ERRCODE='PT400';
  END IF;
  FOR conn IN
    SELECT c.* FROM sdl_calendar.connections c
    JOIN sdl_calendar.bindings b ON b.id=c.binding_id AND b.approved
    JOIN public.teams t ON t.id=c.team_id AND t.status='active'
    JOIN public.organizations o ON o.id=t.organization_id AND o.status='active'
    WHERE c.last_slot IS NULL OR c.last_slot < p_slot
    ORDER BY c.team_id LIMIT 100 FOR UPDATE OF c SKIP LOCKED
  LOOP
    INSERT INTO sdl_calendar.jobs(team_id,version) VALUES(conn.team_id,conn.version)
    ON CONFLICT(team_id) DO NOTHING;
    UPDATE sdl_calendar.connections SET last_slot=p_slot WHERE team_id=conn.team_id;
    count_enqueued := count_enqueued+1;
  END LOOP;
  RETURN count_enqueued;
END $$;

CREATE FUNCTION public.sdl_calendar_job_claim()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE candidate uuid; job sdl_calendar.jobs; conn sdl_calendar.connections; provider text;
BEGIN
  FOR candidate IN
    SELECT team_id FROM sdl_calendar.jobs
    WHERE available_at<=now() AND (lease IS NULL OR lease_expires<=now())
    ORDER BY available_at,team_id LIMIT 40
  LOOP
    PERFORM 1 FROM public.teams WHERE id=candidate FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT * INTO conn FROM sdl_calendar.connections WHERE team_id=candidate FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT * INTO job FROM sdl_calendar.jobs WHERE team_id=candidate
      AND available_at<=now() AND (lease IS NULL OR lease_expires<=now()) FOR UPDATE SKIP LOCKED;
    IF NOT FOUND THEN CONTINUE; END IF;
    SELECT b.provider_calendar INTO provider FROM sdl_calendar.bindings b
      JOIN public.teams t ON t.id=b.team_id AND t.status='active'
      JOIN public.organizations o ON o.id=t.organization_id AND o.status='active'
      WHERE b.id=conn.binding_id AND b.approved;
    IF provider IS NULL OR conn.version<>job.version OR NOT sdl_calendar.job_actor_allowed(job) THEN
      DELETE FROM sdl_calendar.jobs WHERE team_id=candidate;
      CONTINUE;
    END IF;
    IF job.attempts>=3 THEN
      UPDATE sdl_calendar.connections SET failure=CASE WHEN failure='source_lost' THEN failure ELSE 'temporary' END
        WHERE team_id=candidate;
      DELETE FROM sdl_calendar.jobs WHERE team_id=candidate;
      CONTINUE;
    END IF;
    IF job.lease IS NOT NULL THEN
      UPDATE sdl_calendar.connections SET failure=CASE WHEN failure='source_lost' THEN failure ELSE 'temporary' END
        WHERE team_id=candidate;
    END IF;
    UPDATE sdl_calendar.jobs SET lease=gen_random_uuid(),lease_expires=now()+interval '3 minutes',attempts=attempts+1
      WHERE team_id=candidate RETURNING * INTO job;
    UPDATE sdl_calendar.connections SET last_attempt=now() WHERE team_id=candidate;
    RETURN jsonb_build_object('teamId',candidate,'version',job.version::text,'lease',job.lease,
      'calendarId',provider,'timeMin',now(),'timeMax',now()+interval '4320 hours');
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION public.sdl_calendar_job_finish(
  p_team uuid,p_version bigint,p_lease uuid,p_events jsonb DEFAULT NULL,p_failure text DEFAULT NULL
)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = '' AS $$
DECLARE job sdl_calendar.jobs; conn sdl_calendar.connections; coverage timestamptz; namespace uuid;
BEGIN
  PERFORM 1 FROM public.teams t JOIN public.organizations o ON o.id=t.organization_id
    WHERE t.id=p_team AND t.status='active' AND o.status='active' FOR UPDATE OF t;
  IF NOT FOUND THEN RETURN false; END IF;
  SELECT * INTO conn FROM sdl_calendar.connections WHERE team_id=p_team FOR UPDATE;
  SELECT event_namespace INTO namespace FROM sdl_calendar.bindings WHERE id=conn.binding_id AND approved;
  IF conn.version IS DISTINCT FROM p_version OR namespace IS NULL THEN RETURN false; END IF;
  SELECT * INTO job FROM sdl_calendar.jobs WHERE team_id=p_team FOR UPDATE;
  IF job.lease IS NULL OR job.lease IS DISTINCT FROM p_lease OR job.version<>p_version
     OR job.lease_expires<=now() THEN RETURN false; END IF;
  IF NOT sdl_calendar.job_actor_allowed(job) THEN
    DELETE FROM sdl_calendar.jobs WHERE team_id=p_team;
    RETURN false;
  END IF;
  IF p_failure IS NOT NULL THEN
    IF p_events IS NOT NULL OR p_failure NOT IN ('temporary','source_lost','invalid') THEN
      RAISE EXCEPTION 'Invalid Calendar failure' USING ERRCODE='PT400';
    END IF;
    UPDATE sdl_calendar.connections SET
      failure=CASE WHEN failure='source_lost' THEN failure ELSE p_failure END,
      generation=CASE WHEN p_failure='source_lost' THEN NULL ELSE generation END WHERE team_id=p_team;
    IF p_failure='temporary' AND job.attempts<3 THEN
      UPDATE sdl_calendar.jobs SET lease=NULL,lease_expires=NULL,
        available_at=now()+CASE WHEN job.attempts=1 THEN interval '1 minute' ELSE interval '5 minutes' END
        WHERE team_id=p_team;
    ELSE DELETE FROM sdl_calendar.jobs WHERE team_id=p_team;
    END IF;
    RETURN true;
  END IF;

  IF jsonb_typeof(p_events) IS DISTINCT FROM 'array' OR jsonb_array_length(p_events)>5000 THEN
    RAISE EXCEPTION 'Invalid Calendar snapshot' USING ERRCODE='PT400';
  END IF;
  coverage := conn.last_attempt+interval '4320 hours';
  INSERT INTO sdl_calendar.events(team_id,id,source_id,title,location,kind,all_day,
       starts_at,ends_at,start_date,end_date,sort_at,ends_at_sort)
  SELECT p_team,left(encode(sha256(convert_to(namespace::text || ':' || x.id,'UTF8')),'hex'),32)::uuid,
      x.id,x.title,x.location,x.kind,x."allDay",x."startsAt",x."endsAt",x."startDate",x."endDateExclusive",
      coalesce(x."startsAt",x."startDate"::timestamp AT TIME ZONE 'Asia/Hong_Kong'),
      coalesce(x."endsAt",x."endDateExclusive"::timestamp AT TIME ZONE 'Asia/Hong_Kong')
  FROM jsonb_to_recordset(p_events) AS x(id text,title text,location text,kind text,"allDay" boolean,
       "startsAt" timestamptz,"endsAt" timestamptz,"startDate" date,"endDateExclusive" date)
  ON CONFLICT(team_id,source_id) DO UPDATE SET title=excluded.title,location=excluded.location,kind=excluded.kind,
      all_day=excluded.all_day,starts_at=excluded.starts_at,ends_at=excluded.ends_at,start_date=excluded.start_date,
      end_date=excluded.end_date,sort_at=excluded.sort_at,ends_at_sort=excluded.ends_at_sort;
  DELETE FROM sdl_calendar.events e WHERE e.team_id=p_team
    AND NOT EXISTS (SELECT 1 FROM jsonb_array_elements(p_events) x WHERE x->>'id'=e.source_id);
  UPDATE sdl_calendar.connections SET generation=gen_random_uuid(),last_success=now(),coverage_end=coverage,failure=NULL
    WHERE team_id=p_team;
  DELETE FROM sdl_calendar.jobs WHERE team_id=p_team;
  RETURN true;
END $$;

REVOKE ALL ON ALL FUNCTIONS IN SCHEMA sdl_calendar FROM PUBLIC, anon, authenticated, service_role;
REVOKE ALL ON FUNCTION public.sdl_calendar_home(uuid[]),public.sdl_calendar_team(uuid,text,integer),
  public.sdl_calendar_settings(uuid),public.sdl_calendar_configure(uuid,uuid,bigint,uuid),
  public.sdl_calendar_refresh(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_calendar_home(uuid[]),public.sdl_calendar_team(uuid,text,integer),
  public.sdl_calendar_settings(uuid),public.sdl_calendar_configure(uuid,uuid,bigint,uuid),
  public.sdl_calendar_refresh(uuid,uuid) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_calendar_job_schedule(timestamptz),public.sdl_calendar_job_claim(),
  public.sdl_calendar_job_finish(uuid,bigint,uuid,jsonb,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_calendar_job_schedule(timestamptz),public.sdl_calendar_job_claim(),
  public.sdl_calendar_job_finish(uuid,bigint,uuid,jsonb,text) TO service_role;
COMMIT;
