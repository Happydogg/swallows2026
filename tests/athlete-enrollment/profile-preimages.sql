-- Reviewed staging dependency for the split-approval fixture.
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
 AND pm.organization_id=t.organization_id AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL)
 ORDER BY a.id LIMIT p_limit;
END;
$function$;
