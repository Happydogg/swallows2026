BEGIN;
SET LOCAL lock_timeout='5s';

DO $$
BEGIN
  IF EXISTS (
    SELECT FROM (VALUES
    ('public.sdl_004_approve_statistics(uuid,text[])','3a98a9a48522425d9bb987461437e6ce'),
    ('public.sdl_004_pilot_attest_session(uuid,text)','146ae79c1a3ff0bbb839acbb98737604'),
    ('public.sdl_004_pilot_officialize(uuid)','2645d8931f77bdc2eb38730c587be7d8'),
    ('public.sdl_004_pilot_review_performance(uuid,text,text,integer)','4f285b2db911296439756154817614f6'),
    ('public.sdl_004_pilot_correct_performance(uuid,text,numeric,date,text,integer)','1f321ee227245e4df89fa25f11e75b2b'),
    ('public.sdl_004_pilot_save_growth(uuid,date,numeric,numeric,uuid,integer,text)','c65ef6c9a5d1cffb795168cc2e823adb'),
    ('public.sdl_004_pilot_performance(uuid,uuid,text)','0bbe680122ec6f3038302049413f6bf6'),
    ('public.sdl_v5_correct_official(uuid,text,numeric,date,text,uuid,text,uuid)','fb804fc50238e285fef5b2edce5c582f'),
    ('sdl_rbac_v5.submit_performance_core(uuid,text,numeric,date,text,uuid,boolean,uuid,uuid,text)','2aa16bc9eecbc7827b3072bb3978e68e'),
    ('public.sdl_004_pilot_submit_performance(uuid,text,numeric,date,text,uuid,boolean,uuid,uuid)','f7d4ca15c200ecc903945a6f2de5ec18')
    ) reviewed(signature,body_md5)
    LEFT JOIN pg_catalog.pg_proc p ON p.oid=to_regprocedure(reviewed.signature)
    WHERE md5(p.prosrc) IS DISTINCT FROM reviewed.body_md5
  ) THEN
    RAISE EXCEPTION 'Reconcile staged performance function definitions before SDL-004B team scope';
  END IF;
END $$;

-- Null identifies earlier records written without a team. Keep historical rows intact.
ALTER TABLE public.sdl_performance_submissions ADD COLUMN team_id uuid;
ALTER TABLE public.sdl_performance_submissions ADD CONSTRAINT sdl_performance_team_org_fkey
  FOREIGN KEY (team_id,organization_id) REFERENCES public.teams(id,organization_id);
CREATE INDEX sdl_performance_team_queue_idx
  ON public.sdl_performance_submissions (team_id,status,created_at DESC) WHERE team_id IS NOT NULL;
CREATE INDEX sdl_performance_source_session_idx
  ON public.sdl_performance_submissions(session_id) WHERE session_id IS NOT NULL;

CREATE FUNCTION sdl_rbac_v5.performance_team(p_player uuid,p_bound uuid,p_history boolean)
RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT coalesce(p_bound,CASE WHEN count(DISTINCT m.team_id)=1 THEN min(m.team_id::text)::uuid END)
  FROM public.players p JOIN public.player_team_memberships m ON m.player_id=p.id AND m.organization_id=p.organization_id
    JOIN public.teams t ON t.id=m.team_id AND t.organization_id=m.organization_id
  WHERE p.id=p_player AND (p_history OR (m.status='active' AND m.end_date IS NULL
    AND m.start_date<=CURRENT_DATE AND t.status='active'));
$$;

CREATE FUNCTION sdl_rbac_v5.performance_team_access(p_player uuid,p_team uuid,p_capacity text)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT sdl_rbac_v5.active_actor() AND public.sdl_004_statistics_enrollment(p_player) IS NOT NULL
 AND EXISTS (
   SELECT FROM public.players p JOIN public.player_team_memberships m ON m.player_id=p.id AND m.organization_id=p.organization_id
   JOIN public.teams t ON t.id=m.team_id AND t.organization_id=m.organization_id AND t.status='active'
   WHERE p.id=p_player AND t.id=p_team AND m.status='active' AND m.end_date IS NULL AND m.start_date<=CURRENT_DATE
   AND CASE p_capacity
     WHEN 'coach' THEN sdl_rbac_v5.has_team_staff_role(t.id,'coach')
     WHEN 'staff' THEN sdl_rbac_v5.has_team_staff_role(t.id,'coach')
                  OR sdl_rbac_v5.team_role_gate(t.id,'manage_roster')
     WHEN 'guardian' THEN sdl_rbac_v5.has_player_role(p.id,'guardian')
                  AND sdl_rbac_v5.guardian_team_allowed(auth.uid(),p.organization_id,t.id)
     ELSE false END
 );
$$;

CREATE FUNCTION sdl_rbac_v5.performance_session_team(p_player uuid,p_session uuid)
RETURNS uuid LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE WHEN count(*)<=1 THEN sdl_rbac_v5.performance_team(p_player,min(s.team_id::text)::uuid,true) END
 FROM public.sdl_performance_submissions s WHERE s.session_id=p_session AND s.player_id=p_player;
$$;

CREATE FUNCTION sdl_rbac_v5.lock_performance_team(p_player uuid,p_team uuid)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
  -- Roster writers lock the player before touching individual assignments.
  PERFORM 1 FROM public.players WHERE id=p_player FOR NO KEY UPDATE;
  PERFORM 1 FROM public.player_team_memberships
  WHERE player_id=p_player AND team_id=p_team AND status='active' AND end_date IS NULL
    AND start_date<=CURRENT_DATE FOR SHARE;
END $$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_attest_session(p_session uuid, p_protocol text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE s public.sessions%ROWTYPE;p public.players%ROWTYPE;e public.sdl_club_enrollments%ROWTYPE;r public.sdl_measurement_protocols%ROWTYPE;v numeric;BEGIN
 SELECT * INTO s FROM public.sessions WHERE id=p_session FOR SHARE;
 SELECT * INTO p FROM public.players WHERE id=s.player_id FOR NO KEY UPDATE;
 IF NOT sdl_rbac_v5.performance_team_access(p.id,sdl_rbac_v5.performance_session_team(p.id,s.id),'staff') THEN RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p.id) FOR SHARE;
 SELECT * INTO r FROM public.sdl_measurement_protocols WHERE id=p_protocol AND active;
 IF NOT sdl_rbac_v5.current_measurement_session(s.id)
 THEN RAISE EXCEPTION 'Superseded measurement' USING ERRCODE='PT409'; END IF;
 IF e.id IS NULL OR r.id IS NULL THEN RAISE EXCEPTION 'Active enrollment and explicit protocol required' USING ERRCODE='22023'; END IF;
 v=CASE r.metric WHEN 'exit_velo' THEN s.exit_velo WHEN 'throwing_velo' THEN s.throwing_velo WHEN 'sprint_time' THEN s.sprint_time WHEN 'broad_jump' THEN s.broad_jump END;
 IF v IS NULL OR v<=0 OR v>='Infinity'::numeric THEN RAISE EXCEPTION 'Invalid official value' USING ERRCODE='22023'; END IF;
 INSERT INTO public.sdl_official_statistics(session_id,player_id,athlete_id,organization_id,enrollment_id,enrollment_generation,metric,value,recorded_at,source_hash,approved_by,protocol_id)
 VALUES(s.id,p.id,p.athlete_id,p.organization_id,e.id,e.generation,r.metric,v,s.session_date,public.sdl_004_statistics_source_hash(s.id),(SELECT auth.uid()),r.id)
 ON CONFLICT(session_id,metric) DO UPDATE SET value=EXCLUDED.value,recorded_at=EXCLUDED.recorded_at,source_hash=EXCLUDED.source_hash,invalidated_at=NULL,
 approved_by=EXCLUDED.approved_by,approved_at=now(),protocol_id=EXCLUDED.protocol_id,enrollment_id=EXCLUDED.enrollment_id,enrollment_generation=EXCLUDED.enrollment_generation;
 PERFORM public.sdl_004_pilot_audit(p.id,p.organization_id,'official_statistic_attested',s.id,jsonb_build_object('metric',r.metric,'protocol_id',r.id,'value',v));
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_officialize(p_id uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.sdl_performance_submissions%ROWTYPE;prior public.sdl_performance_submissions%ROWTYPE;proto public.sdl_measurement_protocols%ROWTYPE;sid uuid=gen_random_uuid();target_team uuid;BEGIN
 SELECT * INTO p FROM public.sdl_performance_submissions WHERE id=p_id FOR UPDATE;
 target_team:=sdl_rbac_v5.performance_team(p.player_id,p.team_id,true);
 PERFORM sdl_rbac_v5.lock_performance_team(p.player_id,target_team);
 IF NOT sdl_rbac_v5.performance_team_access(p.player_id,target_team,'staff') THEN RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501'; END IF;
 IF p.source_kind='parent' AND (NOT sdl_rbac_v5.performance_team_access(p.player_id,target_team,'coach')
 OR p.submitted_by=auth.uid() OR p.status<>'pending') THEN RAISE EXCEPTION 'Independent coach review required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sdl_club_enrollments e WHERE e.id=p.enrollment_id AND e.generation=p.enrollment_generation AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now()) THEN RAISE EXCEPTION 'Enrollment changed; resubmit' USING ERRCODE='PT409'; END IF;
 IF p.supersedes IS NOT NULL THEN
  SELECT * INTO prior FROM public.sdl_performance_submissions WHERE id=p.supersedes AND player_id=p.player_id FOR UPDATE;
  IF prior.id IS NULL OR prior.superseded_by IS NOT NULL OR prior.enrollment_id<>p.enrollment_id
  OR prior.enrollment_generation<>p.enrollment_generation
  OR sdl_rbac_v5.performance_team(prior.player_id,prior.team_id,true) IS DISTINCT FROM target_team OR (p.source_kind<>'parent' AND prior.status<>'approved') THEN RAISE EXCEPTION 'Correction changed; refresh' USING ERRCODE='PT409'; END IF;
  UPDATE public.sdl_official_statistics SET invalidated_at=now() WHERE session_id=prior.session_id;
  UPDATE public.sdl_performance_submissions SET superseded_by=p.id WHERE id=prior.id;
 END IF;
 SELECT * INTO proto FROM public.sdl_measurement_protocols WHERE id=p.protocol_id AND active;
 IF proto.id IS NULL THEN RAISE EXCEPTION 'Protocol unavailable' USING ERRCODE='22023'; END IF;
 INSERT INTO public.sessions(id,player_id,session_date,exit_velo,throwing_velo,sprint_time,broad_jump)
 VALUES(sid,p.player_id,p.measurement_date,CASE WHEN proto.metric='exit_velo' THEN p.value END,CASE WHEN proto.metric='throwing_velo' THEN p.value END,
 CASE WHEN proto.metric='sprint_time' THEN p.value END,CASE WHEN proto.metric='broad_jump' THEN p.value END);
 UPDATE public.sdl_performance_submissions SET session_id=sid,team_id=target_team WHERE id=p.id;
 PERFORM public.sdl_004_pilot_attest_session(sid,proto.id);
END;
$function$;

CREATE FUNCTION sdl_rbac_v5.submit_performance_scoped(p_player uuid, p_protocol text, p_value numeric, p_date date, p_evidence text, p_key uuid, p_official boolean DEFAULT false, p_video uuid DEFAULT NULL::uuid, p_supersedes uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text, p_team uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
DECLARE e public.sdl_club_enrollments%ROWTYPE;proto public.sdl_measurement_protocols%ROWTYPE;r public.sdl_performance_submissions%ROWTYPE;org uuid;fingerprint text;target_team uuid;prior_team uuid;BEGIN
 IF NOT public.sdl_004_session_active() OR p_official IS NULL OR NOT(CASE WHEN p_official THEN sdl_rbac_v5.player_role_gate(p_player,'enter_official_statistics') ELSE sdl_rbac_v5.guardian_participates(auth.uid(),p_player) END) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_official AND p_supersedes IS NOT NULL AND (p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500) THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023'; END IF;
 IF p_supersedes IS NOT NULL THEN
   SELECT sdl_rbac_v5.performance_team(prior.player_id,prior.team_id,true) INTO prior_team
   FROM public.sdl_performance_submissions prior WHERE prior.id=p_supersedes AND prior.player_id=p_player FOR UPDATE;
   IF prior_team IS NULL OR (p_team IS NOT NULL AND p_team<>prior_team) THEN
     RAISE EXCEPTION 'Correction team unavailable or requires review' USING ERRCODE='PT409';
   END IF;
   target_team:=prior_team;
 ELSE
   target_team:=sdl_rbac_v5.performance_team(p_player,p_team,false);
 END IF;
 IF target_team IS NULL THEN RAISE EXCEPTION 'Select a team for this measurement' USING ERRCODE='PT409'; END IF;
 PERFORM sdl_rbac_v5.lock_performance_team(p_player,target_team);
 IF NOT sdl_rbac_v5.performance_team_access(p_player,target_team,CASE WHEN p_official THEN 'staff' ELSE 'guardian' END) THEN
   RAISE EXCEPTION 'Measurement team access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p_player) FOR SHARE;
 SELECT * INTO proto FROM public.sdl_measurement_protocols WHERE id=p_protocol AND active;
 IF e.id IS NULL OR proto.id IS NULL OR p_date IS NULL OR p_date>CURRENT_DATE OR p_date<'1900-01-01' OR p_value IS NULL OR NOT(p_value>0 AND p_value<='500')
 OR p_evidence IS NULL OR char_length(btrim(p_evidence)) NOT BETWEEN 1 AND 1000 OR p_key IS NULL THEN RAISE EXCEPTION 'Invalid performance measurement' USING ERRCODE='22023'; END IF;
 IF p_video IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sdl_video_submissions WHERE id=p_video AND player_id=p_player AND public.sdl_004_submission_can_read(id)) THEN RAISE EXCEPTION 'Evidence unavailable' USING ERRCODE='42501'; END IF;
 SELECT organization_id INTO org FROM public.players WHERE id=p_player;
 fingerprint=md5(jsonb_build_array(p_player,p_protocol,p_value,p_date,p_evidence,p_official,p_video,p_supersedes)::text);
 PERFORM pg_advisory_xact_lock(hashtextextended((SELECT auth.uid())::text||p_key::text,0));
 SELECT * INTO r FROM public.sdl_performance_submissions WHERE submitted_by=(SELECT auth.uid()) AND request_key=p_key;
 IF r.id IS NOT NULL THEN
  IF r.request_fingerprint<>fingerprint OR sdl_rbac_v5.performance_team(r.player_id,r.team_id,true) IS DISTINCT FROM target_team THEN RAISE EXCEPTION 'Request key conflict' USING ERRCODE='PT409'; END IF;
  RETURN jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision);
 END IF;
 IF p_supersedes IS NOT NULL AND NOT EXISTS(SELECT 1 FROM public.sdl_performance_submissions
 WHERE id=p_supersedes AND player_id=p_player AND superseded_by IS NULL AND enrollment_id=e.id AND enrollment_generation=e.generation
 AND (status='approved' OR (NOT p_official AND status='rejected' AND submitted_by=auth.uid()))) THEN
 RAISE EXCEPTION 'Invalid correction reference' USING ERRCODE='22023'; END IF;
 INSERT INTO public.sdl_performance_submissions(player_id,organization_id,team_id,enrollment_id,enrollment_generation,protocol_id,value,measurement_date,source_kind,status,submitted_by,evidence,evidence_video_id,reviewed_by,reviewed_at,supersedes,request_key,request_fingerprint)
 VALUES(p_player,org,target_team,e.id,e.generation,p_protocol,p_value,p_date,CASE WHEN p_official THEN CASE WHEN sdl_rbac_v5.has_team_staff_role(target_team,'coach') THEN 'coach'
 WHEN sdl_rbac_v5.has_team_staff_role(target_team,'manager') THEN 'manager' ELSE 'club_admin' END ELSE 'parent' END,CASE WHEN p_official THEN 'approved' ELSE 'pending' END,
 (SELECT auth.uid()),p_evidence,p_video,CASE WHEN p_official THEN (SELECT auth.uid()) END,CASE WHEN p_official THEN now() END,p_supersedes,p_key,fingerprint) RETURNING * INTO r;
 PERFORM public.sdl_004_pilot_audit(p_player,org,CASE WHEN p_official THEN r.source_kind||'_official_entry' ELSE 'performance_submitted' END,r.id,jsonb_build_object('value',p_value,'protocol_id',p_protocol,'measurement_date',p_date,'evidence',p_evidence,'evidence_video_id',p_video));
 IF p_official THEN PERFORM public.sdl_004_pilot_officialize(r.id); END IF;
 RETURN jsonb_build_object('id',r.id,'status',r.status,'revision',r.revision);
END;
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.submit_performance_core(p_player uuid, p_protocol text, p_value numeric, p_date date, p_evidence text, p_key uuid, p_official boolean DEFAULT false, p_video uuid DEFAULT NULL::uuid, p_supersedes uuid DEFAULT NULL::uuid, p_reason text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
BEGIN
 RETURN sdl_rbac_v5.submit_performance_scoped(p_player,p_protocol,p_value,p_date,p_evidence,p_key,p_official,p_video,p_supersedes,p_reason,NULL);
END;
$function$;

CREATE FUNCTION public.sdl_004_pilot_submit_team_performance(p_team uuid, p_player uuid, p_protocol text, p_value numeric, p_date date, p_evidence text, p_key uuid, p_official boolean DEFAULT false, p_video uuid DEFAULT NULL::uuid, p_supersedes uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_session_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_team IS NULL THEN RAISE EXCEPTION 'Team selection required' USING ERRCODE='22023'; END IF;
 IF p_official AND p_supersedes IS NOT NULL THEN RAISE EXCEPTION 'Use official correction RPC with reason' USING ERRCODE='22023'; END IF;
 RETURN sdl_rbac_v5.submit_performance_scoped(p_player,p_protocol,p_value,p_date,p_evidence,p_key,p_official,p_video,p_supersedes,NULL,p_team);
END; $function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_review_performance(p_id uuid, p_decision text, p_note text, p_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.sdl_performance_submissions%ROWTYPE;target_team uuid;BEGIN
 SELECT * INTO p FROM public.sdl_performance_submissions WHERE id=p_id FOR UPDATE;
 IF p.supersedes IS NOT NULL THEN
   PERFORM 1 FROM public.sdl_performance_submissions prior WHERE prior.id=p.supersedes AND prior.player_id=p.player_id FOR UPDATE;
 END IF;
 target_team:=sdl_rbac_v5.performance_team(p.player_id,p.team_id,true);
 PERFORM sdl_rbac_v5.lock_performance_team(p.player_id,target_team);
 IF p.id IS NULL OR NOT sdl_rbac_v5.performance_team_access(p.player_id,target_team,'coach') OR p.submitted_by=(SELECT auth.uid()) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p.source_kind<>'parent' OR NOT EXISTS(SELECT 1 FROM public.sdl_club_enrollments e
 WHERE e.id=public.sdl_004_statistics_enrollment(p.player_id) AND e.id=p.enrollment_id AND e.generation=p.enrollment_generation)
 THEN RAISE EXCEPTION 'Scope changed' USING ERRCODE='PT409'; END IF;
 IF p.revision IS DISTINCT FROM p_revision OR p.status<>'pending' THEN RAISE EXCEPTION 'Submission already changed; refresh' USING ERRCODE='PT409'; END IF;
 IF p_decision IS NULL OR p_decision NOT IN('approved','rejected','correction_requested') OR p_note IS NULL OR char_length(p_note)>1000 OR (p_decision<>'approved' AND char_length(btrim(p_note))=0) THEN RAISE EXCEPTION 'Review decision and reason required' USING ERRCODE='22023'; END IF;
 IF p_decision='approved' AND p.supersedes IS NOT NULL AND length(btrim(p_note)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Correction approval requires a reason' USING ERRCODE='22023'; END IF;
 IF p_decision='approved' THEN PERFORM public.sdl_004_pilot_officialize(p.id); END IF;
 UPDATE public.sdl_performance_submissions SET team_id=target_team,status=p_decision,reviewed_by=(SELECT auth.uid()),reviewed_at=now(),review_note=p_note,revision=revision+1 WHERE id=p.id;
 IF p_decision='approved' AND p.supersedes IS NOT NULL THEN
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason) VALUES(auth.uid(),'official_correction',p.organization_id,p.player_id,p.id,p_note);
 END IF;
 PERFORM public.sdl_004_pilot_audit(p.player_id,p.organization_id,'performance_'||p_decision,p.id,jsonb_build_object('note',p_note,'revision',p.revision+1,'value',p.value,'protocol_id',p.protocol_id,'evidence',p.evidence));
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_correct_performance(p_id uuid, p_protocol text, p_value numeric, p_date date, p_evidence text, p_revision integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.sdl_performance_submissions%ROWTYPE;target_team uuid;BEGIN
 SELECT * INTO p FROM public.sdl_performance_submissions WHERE id=p_id FOR UPDATE;
 target_team:=sdl_rbac_v5.performance_team(p.player_id,p.team_id,true);
 PERFORM sdl_rbac_v5.lock_performance_team(p.player_id,target_team);
 IF p.id IS NULL OR p.submitted_by IS DISTINCT FROM auth.uid() OR p.source_kind<>'parent' OR NOT EXISTS(
 SELECT 1 FROM public.sdl_club_enrollments e WHERE e.id=public.sdl_004_statistics_enrollment(p.player_id)
 AND e.id=p.enrollment_id AND e.generation=p.enrollment_generation) OR NOT public.sdl_004_session_active() OR NOT sdl_rbac_v5.performance_team_access(p.player_id,target_team,'guardian') THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p.revision IS DISTINCT FROM p_revision OR p.status NOT IN('pending','correction_requested') THEN RAISE EXCEPTION 'Submission cannot be edited; submit a correction for coach review' USING ERRCODE='PT409'; END IF;
 IF NOT EXISTS(SELECT 1 FROM public.sdl_measurement_protocols WHERE id=p_protocol AND active) OR p_value IS NULL OR NOT(p_value>0 AND p_value<=500)
 OR p_date IS NULL OR p_date>CURRENT_DATE OR p_date<'1900-01-01' OR p_evidence IS NULL OR char_length(btrim(p_evidence)) NOT BETWEEN 1 AND 1000 THEN RAISE EXCEPTION 'Invalid correction' USING ERRCODE='22023'; END IF;
 PERFORM public.sdl_004_pilot_audit(p.player_id,p.organization_id,'performance_corrected',p.id,jsonb_build_object('previous',jsonb_build_object('value',p.value,'protocol_id',p.protocol_id,'measurement_date',p.measurement_date,'evidence',p.evidence),'value',p_value,'protocol_id',p_protocol,'measurement_date',p_date,'evidence',p_evidence,'revision',p.revision+1));
 UPDATE public.sdl_performance_submissions SET team_id=target_team,protocol_id=p_protocol,value=p_value,measurement_date=p_date,evidence=p_evidence,status='pending',review_note='',reviewed_by=NULL,reviewed_at=NULL,revision=revision+1 WHERE id=p.id;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_correct_official(p_prior uuid, p_protocol text, p_value numeric, p_date date, p_evidence text, p_request uuid, p_reason text, p_video uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE prior public.sdl_performance_submissions; receipt jsonb; previous_reason text;
BEGIN
 SELECT * INTO prior FROM public.sdl_performance_submissions WHERE id=p_prior;
 IF prior.status IS DISTINCT FROM 'approved' OR NOT sdl_rbac_v5.performance_team_access(prior.player_id,sdl_rbac_v5.performance_team(prior.player_id,prior.team_id,true),'staff') THEN
 RAISE EXCEPTION 'Official correction denied' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023'; END IF;
 receipt:=sdl_rbac_v5.submit_performance_core(prior.player_id,p_protocol,p_value,p_date,p_evidence,p_request,true,p_video,p_prior,p_reason);
 SELECT e.reason INTO previous_reason FROM sdl_rbac_v5.events e WHERE e.target_id=(receipt->>'id')::uuid AND e.action='official_correction';
 IF FOUND THEN
   IF previous_reason<>p_reason THEN RAISE EXCEPTION 'Correction reason changed' USING ERRCODE='PT409'; END IF;
 ELSE
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 VALUES(auth.uid(),'official_correction',prior.organization_id,prior.player_id,(receipt->>'id')::uuid,p_reason);
 END IF;
 RETURN receipt;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_approve_statistics(p_session uuid, p_metrics text[])
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE pid uuid; target_team uuid;BEGIN
 SELECT player_id INTO pid FROM public.sessions WHERE id=p_session;
 target_team:=sdl_rbac_v5.performance_session_team(pid,p_session);
 PERFORM sdl_rbac_v5.lock_performance_team(pid,target_team);
 IF NOT sdl_rbac_v5.performance_team_access(pid,target_team,'coach') THEN RAISE EXCEPTION 'Assigned coach required' USING ERRCODE='42501'; END IF;
 IF p_metrics IS NULL OR cardinality(p_metrics)>0 THEN RAISE EXCEPTION 'Explicit protocol attestation required; use the performance workflow' USING ERRCODE='22023'; END IF;
 UPDATE public.sdl_official_statistics SET invalidated_at=now() WHERE session_id=p_session;
 PERFORM public.sdl_004_pilot_audit(pid,(SELECT organization_id FROM public.players WHERE id=pid),'official_statistics_revoked',p_session,'{}');
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_performance(p_player uuid DEFAULT NULL::uuid, p_team uuid DEFAULT NULL::uuid, p_status text DEFAULT 'all'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT public.sdl_004_session_active() OR (p_player IS NOT NULL AND NOT (sdl_rbac_v5.can_view_player(p_player)
 OR EXISTS(SELECT 1 FROM public.players pp WHERE pp.id=p_player AND sdl_rbac_v5.is_club_admin(pp.organization_id))
 OR (p_team IS NULL AND NOT sdl_rbac_v5.csv_requested() AND EXISTS(SELECT 1 FROM public.sdl_performance_submissions history WHERE history.player_id=p_player
 AND sdl_rbac_v5.historical_staff_view(p_player,'performance',history.id))))) OR (p_player IS NULL AND p_team IS NULL) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_status NOT IN('all','pending','approved','rejected','correction_requested') THEN RAISE EXCEPTION 'Invalid status' USING ERRCODE='22023'; END IF;
 IF p_team IS NOT NULL AND NOT (sdl_rbac_v5.team_role_gate(p_team,'manage_roster') OR sdl_rbac_v5.has_team_staff_role(p_team,'coach')
 OR (sdl_rbac_v5.platform_allowed('view') AND EXISTS(SELECT 1 FROM public.teams WHERE id=p_team))) THEN
 RAISE EXCEPTION 'Team access denied' USING ERRCODE='42501'; END IF;
 IF sdl_rbac_v5.platform_allowed('view') THEN INSERT INTO sdl_rbac_v5.events(actor,action,team_id,player_id,reason)
 VALUES(auth.uid(),'platform_performance_read',p_team,p_player,'Private performance page'); END IF;
 RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',p.id,'player_id',p.player_id,'team_id',sdl_rbac_v5.performance_team(p.player_id,p.team_id,true),'preferred_name',player.preferred_name,'protocol_id',p.protocol_id,'metric',proto.metric,'unit',proto.unit,'protocol_label',proto.label,'distance_m',proto.distance_m,
 'value',p.value,'measurement_date',p.measurement_date,'status',p.status,'source_kind',p.source_kind,'revision',p.revision,'evidence',p.evidence,'evidence_video_id',p.evidence_video_id,
 'review_note',p.review_note,'recorded_by',p.submitted_by,'reviewed_by',p.reviewed_by,'created_at',p.created_at,'supersedes',p.supersedes,'superseded_by',p.superseded_by,
 'can_review',p.source_kind='parent' AND p.submitted_by<>(SELECT auth.uid()) AND p.status='pending'
 AND sdl_rbac_v5.performance_team_access(p.player_id,sdl_rbac_v5.performance_team(p.player_id,p.team_id,true),'coach'),
 'history',coalesce((SELECT jsonb_agg(jsonb_build_object('action',ev.action,'actor',ev.actor,'at',ev.occurred_at,'details',ev.details) ORDER BY ev.event_order)FROM public.sdl_pilot_events ev WHERE ev.target=p.id),'[]') || coalesce((SELECT jsonb_agg(jsonb_build_object('action',ev.action,'actor',ev.actor,'at',ev.occurred_at,'details',jsonb_build_object('reason',ev.reason)) ORDER BY ev.occurred_at,ev.id) FROM sdl_rbac_v5.events ev WHERE ev.target_id=p.id AND ev.player_id=p.player_id AND ev.organization_id=p.organization_id AND ev.action='official_correction'),'[]'::jsonb))ORDER BY p.created_at DESC,p.id)
 FROM(SELECT s.* FROM public.sdl_performance_submissions s WHERE (p_player IS NULL OR s.player_id=p_player)
 AND ((sdl_rbac_v5.can_view_player(s.player_id) AND (sdl_rbac_v5.has_player_role(s.player_id,'guardian') OR sdl_rbac_v5.platform_allowed('view')
 OR EXISTS(SELECT 1 FROM public.sdl_club_enrollments en WHERE en.id=public.sdl_004_statistics_enrollment(s.player_id) AND en.id=s.enrollment_id AND en.generation=s.enrollment_generation)))
 OR sdl_rbac_v5.is_club_admin(s.organization_id)
 OR (p_team IS NULL AND sdl_rbac_v5.historical_staff_view(s.player_id,'performance',s.id)))
 AND (p_status='all' OR s.status=p_status) AND (p_team IS NULL OR (sdl_rbac_v5.performance_team(s.player_id,s.team_id,true)=p_team AND EXISTS(SELECT 1 FROM public.player_team_memberships pm WHERE pm.team_id=p_team AND pm.player_id=s.player_id
 AND pm.organization_id=s.organization_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE)))
 ORDER BY s.created_at DESC,s.id LIMIT 100)p JOIN public.players player ON player.id=p.player_id JOIN public.sdl_measurement_protocols proto ON proto.id=p.protocol_id),'[]');
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_pilot_save_growth(p_player uuid, p_date date, p_height numeric, p_weight numeric, p_session uuid DEFAULT NULL::uuid, p_revision integer DEFAULT 0, p_reason text DEFAULT ''::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE s public.sessions%ROWTYPE;rev integer;result uuid;org uuid;role_name text;target_team uuid; BEGIN
 IF NOT public.sdl_004_pilot_can_measure(p_player) THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 IF p_date IS NULL OR p_date>CURRENT_DATE OR p_date<'1900-01-01' OR (p_height IS NULL AND p_weight IS NULL)
 OR (p_height IS NOT NULL AND NOT(p_height BETWEEN 30 AND 250)) OR (p_weight IS NOT NULL AND NOT(p_weight BETWEEN 2 AND 300))
 OR p_revision IS NULL OR p_reason IS NULL OR char_length(p_reason)>500 THEN RAISE EXCEPTION 'Invalid growth measurement' USING ERRCODE='22023'; END IF;
 SELECT organization_id INTO org FROM public.players WHERE id=p_player;
 IF p_session IS NULL THEN INSERT INTO public.sessions(id,player_id,session_date,height_cm,weight_kg)VALUES(gen_random_uuid(),p_player,p_date,p_height,p_weight) RETURNING * INTO s;
 ELSE SELECT * INTO s FROM public.sessions WHERE id=p_session AND player_id=p_player FOR UPDATE;
  IF s.id IS NULL THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
  IF EXISTS (SELECT FROM public.sdl_official_statistics official WHERE official.session_id=s.id)
     OR EXISTS (SELECT FROM public.sdl_performance_submissions submission WHERE submission.session_id=s.id) THEN
    target_team:=sdl_rbac_v5.performance_session_team(p_player,s.id);
    PERFORM sdl_rbac_v5.lock_performance_team(p_player,target_team);
    IF NOT sdl_rbac_v5.performance_team_access(p_player,target_team,'staff')
       AND NOT (sdl_rbac_v5.performance_team_access(p_player,target_team,'guardian')
         AND p_date=s.session_date AND p_height IS NOT DISTINCT FROM s.height_cm) THEN
      RAISE EXCEPTION 'Use a separate private growth measurement for this official session' USING ERRCODE='42501';
    END IF;
  END IF;
  IF char_length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023'; END IF;
  IF p_date<>s.session_date AND EXISTS(SELECT 1 FROM jsonb_each(to_jsonb(s)) item WHERE item.key NOT IN('id','player_id','session_date','height_cm','weight_kg','created_at','updated_at') AND item.value<>'null'::jsonb) THEN RAISE EXCEPTION 'Keep the performance session date; add a separate growth measurement if needed' USING ERRCODE='22023'; END IF;
 END IF;
 SELECT coalesce(max(revision),0) INTO rev FROM public.sdl_growth_events WHERE session_id=s.id;
 IF rev<>p_revision THEN RAISE EXCEPTION 'Measurement changed; refresh' USING ERRCODE='PT409'; END IF;
 role_name=CASE WHEN public.sdl_004_guardian_for((SELECT auth.uid()),p_player) THEN 'guardian' WHEN sdl_rbac_v5.has_player_role(p_player,'coach') THEN 'coach'
 WHEN sdl_rbac_v5.has_player_role(p_player,'manager') THEN 'manager' ELSE 'club_admin' END;
 INSERT INTO public.sdl_growth_events(session_id,player_id,revision,measurement_date,height_cm,weight_kg,previous,reason,recorded_by,recorded_role)
 VALUES(s.id,p_player,rev+1,p_date,p_height,p_weight,CASE WHEN p_session IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('measurement_date',s.session_date,'height_cm',s.height_cm,'weight_kg',s.weight_kg)END,coalesce(p_reason,''),(SELECT auth.uid()),role_name);
 UPDATE public.sessions SET session_date=p_date,height_cm=p_height,weight_kg=p_weight WHERE id=s.id;
 PERFORM public.sdl_004_pilot_audit(p_player,org,'growth_saved',s.id,jsonb_build_object('revision',rev+1,'reason',p_reason));RETURN jsonb_build_object('id',s.id,'revision',rev+1);
END;
$function$;

CREATE FUNCTION public.sdl_004_pilot_team_baseball_profile(p_player uuid,p_team uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  number text;
BEGIN
  IF NOT (sdl_rbac_v5.performance_team_access(p_player,p_team,'staff')
       OR sdl_rbac_v5.performance_team_access(p_player,p_team,'guardian')) THEN
    RAISE EXCEPTION 'Profile team access denied' USING ERRCODE='42501';
  END IF;
  SELECT jersey INTO number FROM public.player_team_memberships
  WHERE player_id=p_player AND team_id=p_team AND status='active' AND end_date IS NULL AND start_date<=CURRENT_DATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Profile team access denied' USING ERRCODE='42501'; END IF;
  RETURN public.sdl_004_pilot_baseball_profile(p_player) || jsonb_build_object('team_id',p_team,'jersey',number);
END $$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.performance_team(uuid,uuid,boolean),
  sdl_rbac_v5.performance_team_access(uuid,uuid,text), sdl_rbac_v5.performance_session_team(uuid,uuid),
  sdl_rbac_v5.lock_performance_team(uuid,uuid),
  sdl_rbac_v5.submit_performance_scoped(uuid,text,numeric,date,text,uuid,boolean,uuid,uuid,text,uuid)
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_004_pilot_submit_team_performance(uuid,uuid,text,numeric,date,text,uuid,boolean,uuid,uuid),
  public.sdl_004_pilot_team_baseball_profile(uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_004_pilot_submit_team_performance(uuid,uuid,text,numeric,date,text,uuid,boolean,uuid,uuid),
  public.sdl_004_pilot_team_baseball_profile(uuid,uuid) TO authenticated;

COMMIT;
