-- Hosted staging migration 20261218052908_sdl004_video_consent_voluntary_reacceptance.
-- Do not independently apply to production; existing staging fixture gate is preserved.
-- SDL-004: only an authenticated guardian's own evidenced current-generation withdrawal is reversible.
-- Other objections, historical generations, restrictions and the staging fixture gate are unchanged.
CREATE FUNCTION sdl_rbac_v5.reversible_video_withdrawals(p_enrollment uuid,p_generation uuid)
 RETURNS SETOF uuid LANGUAGE sql STABLE SET search_path TO ''
AS $function$
 SELECT ob.id FROM sdl_rbac_v5.guardian_objections ob
 JOIN public.sdl_club_enrollments en ON en.id=ob.enrollment_id AND en.generation=ob.generation
   AND en.athlete_id=ob.athlete_id AND en.organization_id=ob.organization_id
 JOIN sdl_rbac_v5.preferences pr ON pr.enrollment_id=ob.enrollment_id AND pr.generation=ob.generation
   AND pr.guardian=ob.guardian_id AND pr.category='video' AND NOT pr.accepted
 WHERE ob.enrollment_id=p_enrollment AND ob.generation=p_generation AND ob.guardian_id=auth.uid()
   AND ob.category='video' AND ob.recorded_at=pr.changed_at
   AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.objection_resolutions rr WHERE rr.objection_id=ob.id)
   AND EXISTS(SELECT 1 FROM public.sdl_club_consent_events ev JOIN public.sdl_club_consents cc ON cc.id=ev.consent_id
      WHERE ev.enrollment_id=ob.enrollment_id AND ev.actor=ob.guardian_id AND ev.action='withdrawn'
        AND ev.occurred_at=ob.recorded_at AND cc.withdrawn_at=ob.recorded_at
        AND cc.enrollment_id=ob.enrollment_id AND cc.enrollment_generation=ob.generation
        AND cc.athlete_id=ob.athlete_id AND cc.organization_id=ob.organization_id
        AND cc.policy_version='sdl004-clubhouse-view-download-v2');
$function$;
REVOKE ALL ON FUNCTION sdl_rbac_v5.reversible_video_withdrawals(uuid,uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.sdl_v5_media_consent_status(p_player uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players%ROWTYPE; e public.sdl_club_enrollments%ROWTYPE; c public.sdl_club_consents%ROWTYPE;
BEGIN
 SELECT * INTO p FROM public.players WHERE id=p_player;
 IF NOT FOUND OR NOT sdl_rbac_v5.active_actor() OR NOT public.sdl_004_guardian_athlete(auth.uid(),p.athlete_id) THEN RAISE EXCEPTION 'Guardian access denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p.id);
 IF NOT FOUND OR NOT sdl_rbac_v5.staging_media_fixture(p.id,e.id,e.generation) THEN RAISE EXCEPTION 'Media fixture unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.sdl_club_consents WHERE id=sdl_rbac_v5.active_media_share_consent(e.id,e.generation);
 RETURN jsonb_build_object('player_id',p.id,'organization_name',(SELECT o.name FROM public.organizations o WHERE o.id=e.organization_id),'enrollment_id',e.id,'generation',e.generation,'policy_version','sdl004-clubhouse-view-download-v2',
 'active',c.id IS NOT NULL,'accepted_at',c.accepted_at,'can_accept',sdl_rbac_v5.guardian_participates(auth.uid(),p.id)
 AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.guardian_objections ob
   WHERE ob.athlete_id=e.athlete_id AND ob.organization_id=e.organization_id AND ob.category='video'
   AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.objection_resolutions rr WHERE rr.objection_id=ob.id)
   AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.reversible_video_withdrawals(e.id,e.generation) x(id) WHERE x.id=ob.id)) AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.preferences pr WHERE pr.enrollment_id=e.id AND pr.generation=e.generation AND pr.category='video' AND NOT pr.accepted AND pr.guardian<>auth.uid()),
 'history',COALESCE((SELECT jsonb_agg(jsonb_build_object('action',x.action,'at',x.created_at,'policy_version',x.policy_version) ORDER BY x.created_at DESC) FROM
 (SELECT CASE WHEN cc.withdrawn_at IS NOT NULL THEN 'withdrawn' WHEN cc.invalidated_at IS NOT NULL THEN 'invalidated' ELSE 'accepted' END action,
 coalesce(cc.withdrawn_at,cc.invalidated_at,cc.accepted_at) created_at,cc.policy_version FROM public.sdl_club_consents cc
 WHERE cc.enrollment_id=e.id AND cc.enrollment_generation=e.generation AND cc.policy_version='sdl004-clubhouse-view-download-v2'
 ORDER BY coalesce(cc.withdrawn_at,cc.invalidated_at,cc.accepted_at) DESC LIMIT 30) x),'[]'::jsonb));
END; $function$
;
CREATE OR REPLACE FUNCTION public.sdl_v5_set_media_consent(p_player uuid, p_generation uuid, p_accept boolean, p_policy text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE p public.players%ROWTYPE; e public.sdl_club_enrollments%ROWTYPE; c public.sdl_club_consents%ROWTYPE;
BEGIN
 IF p_accept IS NULL OR (p_accept AND p_policy IS DISTINCT FROM 'sdl004-clubhouse-view-download-v2') THEN RAISE EXCEPTION 'Explicit current policy required' USING ERRCODE='22023'; END IF;
 SELECT * INTO p FROM public.players WHERE id=p_player;
 IF NOT FOUND OR NOT sdl_rbac_v5.active_actor() OR NOT public.sdl_004_guardian_athlete(auth.uid(),p.athlete_id) THEN RAISE EXCEPTION 'Guardian access denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO e FROM public.sdl_club_enrollments WHERE id=public.sdl_004_statistics_enrollment(p.id) FOR UPDATE;
 IF NOT FOUND OR NOT sdl_rbac_v5.staging_media_fixture(p.id,e.id,e.generation) THEN RAISE EXCEPTION 'Media fixture unavailable' USING ERRCODE='42501'; END IF;
 IF e.generation IS DISTINCT FROM p_generation THEN RAISE EXCEPTION 'Enrollment changed' USING ERRCODE='PT409'; END IF;
 PERFORM 1 FROM public.athlete_guardians WHERE athlete_id=e.athlete_id AND user_id=auth.uid() AND status='verified' FOR SHARE;
 PERFORM 1 FROM public.profiles WHERE id=auth.uid() AND status='active' FOR SHARE;
 IF NOT public.sdl_004_guardian_athlete(auth.uid(),e.athlete_id) OR NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Guardian access denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO c FROM public.sdl_club_consents WHERE enrollment_id=e.id AND enrollment_generation=e.generation AND withdrawn_at IS NULL AND invalidated_at IS NULL FOR UPDATE;
 IF p_accept THEN
  IF NOT sdl_rbac_v5.guardian_participates(auth.uid(),p.id) OR EXISTS(SELECT 1 FROM sdl_rbac_v5.guardian_objections ob
   WHERE ob.athlete_id=e.athlete_id AND ob.organization_id=e.organization_id AND ob.category='video'
   AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.objection_resolutions rr WHERE rr.objection_id=ob.id)
   AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.reversible_video_withdrawals(e.id,e.generation) x(id) WHERE x.id=ob.id))
  OR EXISTS(SELECT 1 FROM sdl_rbac_v5.preferences pr WHERE pr.enrollment_id=e.id AND pr.generation=e.generation AND pr.category='video' AND NOT pr.accepted AND pr.guardian<>auth.uid())
  THEN RAISE EXCEPTION 'Sharing restricted or unresolved objection' USING ERRCODE='42501'; END IF;
  IF c.id IS NOT NULL AND c.policy_version='sdl004-clubhouse-view-download-v2' AND sdl_rbac_v5.active_media_share_consent(e.id,e.generation)=c.id THEN RETURN public.sdl_v5_media_consent_status(p.id); END IF;
  IF c.id IS NOT NULL THEN
   UPDATE public.sdl_club_consents SET invalidated_at=now(),invalidation_reason='policy_replaced' WHERE id=c.id;
   INSERT INTO public.sdl_club_consent_events(enrollment_id,consent_id,actor,action,details) VALUES(e.id,c.id,auth.uid(),'invalidated',jsonb_build_object('reason','policy_replaced'));
  END IF;
  -- Resolve only this caller's own evidenced withdrawal as part of the explicit new consent.
  -- The enrollment row is already locked. All changes roll back if acceptance is not effective.
  WITH resolved AS (
   INSERT INTO sdl_rbac_v5.objection_resolutions(objection_id,verification_ref)
   SELECT x.id,'guardian_voluntary_video_reacceptance:'||auth.uid()::text||':'||e.generation::text
   FROM sdl_rbac_v5.reversible_video_withdrawals(e.id,e.generation) x(id)
   ON CONFLICT (objection_id) DO NOTHING RETURNING objection_id
  )
  INSERT INTO sdl_rbac_v5.events(actor,organization_id,target_id,action,reason)
  SELECT auth.uid(),e.organization_id,r.objection_id,'guardian_objection_resolved','Authenticated guardian voluntarily reaccepted current video policy'
  FROM resolved r;
  PERFORM sdl_rbac_v5.record_preference(e.id,e.generation,'video',true,NULL);
  INSERT INTO public.sdl_club_consents(enrollment_id,enrollment_generation,athlete_id,organization_id,guardian_id,policy_version)
  VALUES(e.id,e.generation,e.athlete_id,e.organization_id,auth.uid(),'sdl004-clubhouse-view-download-v2') RETURNING * INTO c;
  INSERT INTO public.sdl_club_consent_events(enrollment_id,consent_id,actor,action,details)
  VALUES(e.id,c.id,auth.uid(),'accepted',jsonb_build_object('policy_version',c.policy_version,'generation',e.generation,'view',true,'download',true,'synthetic_fixture',true));
  IF sdl_rbac_v5.active_media_share_consent(e.id,e.generation) IS DISTINCT FROM c.id THEN RAISE EXCEPTION 'Consent not effective' USING ERRCODE='42501'; END IF;
 ELSE
  PERFORM sdl_rbac_v5.record_preference(e.id,e.generation,'video',false,NULL);
  IF c.id IS NOT NULL THEN
   UPDATE public.sdl_club_consents SET withdrawn_at=now() WHERE id=c.id;
   INSERT INTO public.sdl_club_consent_events(enrollment_id,consent_id,actor,action,details)
   VALUES(e.id,c.id,auth.uid(),'withdrawn',jsonb_build_object('policy_version',c.policy_version,'generation',e.generation));
  END IF;
 END IF;
 RETURN public.sdl_v5_media_consent_status(p.id);
END; $function$
;
