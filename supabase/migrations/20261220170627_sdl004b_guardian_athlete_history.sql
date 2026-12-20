BEGIN;
SET LOCAL lock_timeout='5s';

CREATE INDEX sdl_history_sessions_player_date ON public.sessions(player_id,session_date DESC,id DESC);
CREATE INDEX sdl_history_official_player_date ON public.sdl_official_statistics(player_id,recorded_at DESC,id DESC);
CREATE INDEX sdl_history_parent_player_date ON public.sdl_performance_submissions(player_id,measurement_date DESC,id DESC)
  WHERE source_kind='parent';
CREATE INDEX sdl_history_submission_session ON public.sdl_performance_submissions(session_id)
  WHERE session_id IS NOT NULL;
CREATE INDEX sdl_history_video_player_date ON public.sdl_video_submissions
  (player_id,((created_at AT TIME ZONE 'UTC')::date) DESC,id DESC);
CREATE INDEX sdl_history_enrollment_athlete_date ON public.sdl_club_enrollments
  (athlete_id,((started_at AT TIME ZONE 'UTC')::date) DESC,id DESC);
CREATE INDEX sdl_history_membership_player_date ON public.player_team_memberships(player_id,start_date DESC,id DESC);

-- Records without a source team cannot establish that they fall outside a local restriction.
CREATE FUNCTION sdl_rbac_v5.guardian_history_record_allowed(p_user uuid,p_org uuid,p_team uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT sdl_rbac_v5.guardian_team_allowed(p_user,p_org,p_team)
    AND (p_team IS NOT NULL OR NOT EXISTS (
      SELECT FROM sdl_rbac_v5.local_restrictions r WHERE r.guardian=p_user AND r.organization_id=p_org
    ));
$$;

-- Historical sessions carry no team unless exactly one source submission supplies it.
CREATE FUNCTION sdl_rbac_v5.guardian_history_session_origin(p_session uuid,p_player uuid,p_org uuid)
RETURNS TABLE(team_id uuid,submission_id uuid,evidence_video_id uuid) LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT x.team_id,x.id,x.evidence_video_id
  FROM (
    SELECT r.team_id,r.id,r.evidence_video_id,count(*) OVER () AS matches
    FROM (
      SELECT s.team_id,s.id,s.evidence_video_id FROM public.sdl_performance_submissions s
      WHERE s.session_id=p_session AND s.player_id=p_player AND s.organization_id=p_org LIMIT 2
    ) r
  ) x
  WHERE x.matches=1;
$$;

-- Reuse the media gates. Shared playback also needs the Family role in that team.
CREATE FUNCTION sdl_rbac_v5.guardian_history_video(p_id uuid,p_player uuid,p_team uuid)
RETURNS TABLE(private_playback boolean,shared_team_id uuid) LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT sdl_rbac_v5.guardian_history_record_allowed(auth.uid(),v.organization_id,NULL)
    AND public.sdl_004_submission_can_read(v.id), shared.team_id
  FROM public.sdl_video_submissions v
  JOIN public.players p ON p.id=v.player_id AND p.athlete_id=v.athlete_id AND p.organization_id=v.organization_id
  LEFT JOIN LATERAL (
    SELECT pub.team_id FROM sdl_rbac_v5.media_team_publications pub
    JOIN public.team_memberships tm ON tm.team_id=pub.team_id
      AND tm.user_id=auth.uid() AND tm.role='parent' AND tm.status='active'
    WHERE pub.media_id=v.id AND (p_team IS NULL OR pub.team_id=p_team)
      AND public.sdl_004_statistics_enrollment(v.player_id) IS NOT NULL
      AND sdl_rbac_v5.guardian_history_record_allowed(auth.uid(),v.organization_id,pub.team_id)
      AND sdl_rbac_v5.media_shared_visible(v.id,pub.team_id)
    ORDER BY pub.team_id LIMIT 1
  ) shared ON true
  WHERE v.id=p_id AND v.player_id=p_player AND public.sdl_004_guardian_for(auth.uid(),p.id);
$$;

CREATE FUNCTION public.sdl_v5_guardian_athletes(p_after uuid DEFAULT NULL,p_limit integer DEFAULT 20)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE rows jsonb; next_id uuid;
BEGIN
  IF NOT sdl_rbac_v5.active_actor() OR NOT EXISTS (
    SELECT FROM public.athlete_guardians g WHERE g.user_id=auth.uid() AND g.status='verified'
  ) THEN RAISE EXCEPTION 'Verified guardian required' USING ERRCODE='42501'; END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 THEN
    RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023';
  END IF;

  WITH page AS MATERIALIZED (
    SELECT g.athlete_id FROM public.athlete_guardians g
    WHERE g.user_id=auth.uid() AND g.status='verified' AND (p_after IS NULL OR g.athlete_id>p_after)
    ORDER BY g.athlete_id LIMIT p_limit+1
  ), visible AS (SELECT athlete_id FROM page ORDER BY athlete_id LIMIT p_limit)
  SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('athlete_id',v.athlete_id,'preferred_name',child.preferred_name)
      ORDER BY v.athlete_id)
    FROM visible v LEFT JOIN LATERAL (
      SELECT p.preferred_name FROM public.players p
      WHERE p.athlete_id=v.athlete_id AND sdl_rbac_v5.guardian_team_allowed(auth.uid(),p.organization_id,NULL)
      ORDER BY (public.sdl_004_statistics_enrollment(p.id) IS NOT NULL) DESC,p.id LIMIT 1
    ) child ON true),'[]'::jsonb),
    CASE WHEN (SELECT count(*) FROM page)>p_limit THEN (SELECT athlete_id FROM visible ORDER BY athlete_id DESC LIMIT 1) END
  INTO rows,next_id;
  RETURN jsonb_build_object('version',1,'items',rows,'next_after',next_id);
END $$;

CREATE FUNCTION public.sdl_v5_guardian_athlete_history(
  p_athlete uuid,
  p_club uuid DEFAULT NULL,
  p_team uuid DEFAULT NULL,
  p_from date DEFAULT NULL,
  p_to date DEFAULT NULL,
  p_types text[] DEFAULT NULL,
  p_cursor jsonb DEFAULT NULL,
  p_limit integer DEFAULT 30
) RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE
  who uuid:=auth.uid();
  kinds text[];
  permitted constant text[]:=ARRAY['enrollment','membership','official','parent','growth','measurement','video'];
  filters jsonb;
  cursor_date date;
  cursor_type text;
  cursor_id uuid;
  rows jsonb;
  next_key jsonb;
BEGIN
  IF NOT sdl_rbac_v5.active_actor() OR NOT public.sdl_004_guardian_athlete(who,p_athlete) THEN
    RAISE EXCEPTION 'Athlete history denied' USING ERRCODE='42501';
  END IF;
  IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR
     (p_from IS NOT NULL AND NOT isfinite(p_from)) OR (p_to IS NOT NULL AND NOT isfinite(p_to)) OR p_from>p_to OR
     (p_types IS NOT NULL AND (cardinality(p_types) NOT BETWEEN 1 AND 7 OR EXISTS (
       SELECT FROM unnest(p_types) v(kind) WHERE v.kind IS NULL OR NOT v.kind=ANY(permitted)
     ))) THEN
    RAISE EXCEPTION 'Invalid history filters' USING ERRCODE='22023';
  END IF;
  SELECT array_agg(DISTINCT v.kind ORDER BY v.kind) INTO kinds FROM unnest(coalesce(p_types,permitted)) v(kind);
  filters:=jsonb_build_object('athlete',p_athlete,'club',p_club,'team',p_team,'from',p_from,'to',p_to,'types',kinds);

  IF p_cursor IS NOT NULL THEN
    IF jsonb_typeof(p_cursor) IS DISTINCT FROM 'object' OR pg_column_size(p_cursor)>2048
       OR p_cursor->'version' IS DISTINCT FROM '1'::jsonb OR p_cursor->'filters' IS DISTINCT FROM filters
       OR NOT coalesce((p_cursor->>'kind')=ANY(kinds),false)
       OR NOT coalesce(p_cursor->>'date' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$',false)
       OR NOT coalesce(p_cursor->>'id' ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',false) THEN
      RAISE EXCEPTION 'Invalid history cursor' USING ERRCODE='22023';
    END IF;
    BEGIN
      cursor_date:=(p_cursor->>'date')::date;
      cursor_type:=p_cursor->>'kind';
      cursor_id:=(p_cursor->>'id')::uuid;
    EXCEPTION WHEN invalid_datetime_format OR datetime_field_overflow THEN
      RAISE EXCEPTION 'Invalid history cursor date' USING ERRCODE='22023';
    END;
  END IF;

  -- One bounded candidate stream per record type. Unknown metadata stays unknown.
  WITH profiles AS MATERIALIZED (
    SELECT p.id,p.organization_id FROM public.players p
    WHERE p.athlete_id=p_athlete AND (p_club IS NULL OR p.organization_id=p_club)
      AND public.sdl_004_guardian_for(who,p.id)
      AND sdl_rbac_v5.guardian_team_allowed(who,p.organization_id,NULL)
  ), edges AS (
    (SELECT 'enrollment'::text AS kind,e.id AS id,(e.started_at AT TIME ZONE 'UTC')::date AS on_date,p.id AS player_id,
       e.organization_id AS organization_id,NULL::uuid AS team_id,e.started_at AS occurred_at,
       jsonb_build_object('status',e.status,'started_at',e.started_at,'ended_at',e.ended_at) AS data
     FROM public.sdl_club_enrollments e LEFT JOIN profiles p ON p.organization_id=e.organization_id
     WHERE 'enrollment'=ANY(kinds) AND (e.athlete_id=p_athlete AND p_team IS NULL AND (p_club IS NULL OR e.organization_id=p_club)
       AND sdl_rbac_v5.guardian_team_allowed(who,e.organization_id,NULL))
       AND (p_from IS NULL OR (e.started_at AT TIME ZONE 'UTC')::date>=p_from) AND (p_to IS NULL OR (e.started_at AT TIME ZONE 'UTC')::date<=p_to)
       AND (cursor_date IS NULL OR ((e.started_at AT TIME ZONE 'UTC')::date,'enrollment'::text,e.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY (e.started_at AT TIME ZONE 'UTC')::date DESC,e.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'membership'::text AS kind,m.id AS id,m.start_date AS on_date,p.id AS player_id,
       m.organization_id AS organization_id,m.team_id AS team_id,NULL::timestamptz AS occurred_at,
       jsonb_build_object('status',m.status,'start_date',m.start_date,'end_date',m.end_date,
         'jersey',m.jersey,'position',m.position) AS data
     FROM profiles p JOIN public.player_team_memberships m ON m.player_id=p.id AND m.organization_id=p.organization_id
     WHERE 'membership'=ANY(kinds) AND ((p_team IS NULL OR m.team_id=p_team) AND sdl_rbac_v5.guardian_history_record_allowed(who,m.organization_id,m.team_id))
       AND (p_from IS NULL OR m.start_date>=p_from) AND (p_to IS NULL OR m.start_date<=p_to)
       AND (cursor_date IS NULL OR (m.start_date,'membership'::text,m.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY m.start_date DESC,m.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'official'::text AS kind,a.id AS id,a.recorded_at AS on_date,p.id AS player_id,
       a.organization_id AS organization_id,origin.team_id AS team_id,NULL::timestamptz AS occurred_at,
       jsonb_build_object('metric',a.metric,'value',CASE WHEN authority.status IN ('official','historical') THEN a.value END,
        'protocol_id',a.protocol_id,'unit',proto.unit,
        'session_id',a.session_id,'submission_id',origin.submission_id,'enrollment_id',a.enrollment_id,
        'evidence_video_id',origin.evidence_video_id,
        'approved_at',a.approved_at,'invalidated_at',a.invalidated_at,'status',authority.status) AS data
     FROM profiles p JOIN public.sdl_official_statistics a ON a.player_id=p.id AND a.organization_id=p.organization_id AND a.athlete_id=p_athlete
     LEFT JOIN public.sdl_measurement_protocols proto ON proto.id=a.protocol_id
     LEFT JOIN public.sdl_club_enrollments e ON e.id=a.enrollment_id AND e.athlete_id=p_athlete AND e.organization_id=a.organization_id
     LEFT JOIN LATERAL sdl_rbac_v5.guardian_history_session_origin(a.session_id,p.id,p.organization_id) origin ON true
     CROSS JOIN LATERAL (SELECT CASE
       WHEN NOT sdl_rbac_v5.current_measurement_session(a.session_id) THEN 'superseded'
       WHEN a.invalidated_at IS NOT NULL OR a.source_hash IS DISTINCT FROM public.sdl_004_statistics_source_hash(a.session_id) THEN 'invalidated'
       WHEN e.id IS NULL OR e.generation<>a.enrollment_generation OR e.status<>'active' OR e.ended_at IS NOT NULL THEN 'historical'
       ELSE 'official' END AS status) authority
     WHERE 'official'=ANY(kinds) AND ((p_team IS NULL OR origin.team_id=p_team) AND sdl_rbac_v5.guardian_history_record_allowed(who,a.organization_id,origin.team_id))
       AND (p_from IS NULL OR a.recorded_at>=p_from) AND (p_to IS NULL OR a.recorded_at<=p_to)
       AND (cursor_date IS NULL OR (a.recorded_at,'official'::text,a.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY a.recorded_at DESC,a.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'parent'::text AS kind,r.id AS id,r.measurement_date AS on_date,p.id AS player_id,
       r.organization_id AS organization_id,r.team_id AS team_id,NULL::timestamptz AS occurred_at,
       jsonb_build_object('status',r.status,'protocol_id',r.protocol_id,'metric',proto.metric,'unit',proto.unit,
        'value',r.value,'submitted_at',r.created_at,'submitted_by_you',r.submitted_by=who,'reviewed_at',r.reviewed_at,
        'revision',r.revision,'session_id',r.session_id,'enrollment_id',r.enrollment_id,'evidence_video_id',r.evidence_video_id,
        'supersedes',r.supersedes,'superseded_by',r.superseded_by) AS data
     FROM profiles p JOIN public.sdl_performance_submissions r ON r.player_id=p.id AND r.organization_id=p.organization_id
     LEFT JOIN public.sdl_measurement_protocols proto ON proto.id=r.protocol_id
     WHERE 'parent'=ANY(kinds) AND (r.source_kind='parent' AND (p_team IS NULL OR r.team_id=p_team)
       AND sdl_rbac_v5.guardian_history_record_allowed(who,r.organization_id,r.team_id))
       AND (p_from IS NULL OR r.measurement_date>=p_from) AND (p_to IS NULL OR r.measurement_date<=p_to)
       AND (cursor_date IS NULL OR (r.measurement_date,'parent'::text,r.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY r.measurement_date DESC,r.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'growth'::text AS kind,s.id AS id,s.session_date AS on_date,p.id AS player_id,
       p.organization_id AS organization_id,origin.team_id AS team_id,NULL::timestamptz AS occurred_at,
       jsonb_build_object('height_cm',s.height_cm,'weight_kg',s.weight_kg,'revision',coalesce(g.revision,0),'recorded_role',g.recorded_role) AS data
     FROM profiles p JOIN public.sessions s ON s.player_id=p.id
     LEFT JOIN LATERAL sdl_rbac_v5.guardian_history_session_origin(s.id,p.id,p.organization_id) origin ON true
     LEFT JOIN LATERAL (SELECT h.revision,h.recorded_role FROM public.sdl_growth_events h
       WHERE h.session_id=s.id AND h.player_id=p.id ORDER BY h.revision DESC LIMIT 1) g ON true
     WHERE 'growth'=ANY(kinds) AND (sdl_rbac_v5.current_measurement_session(s.id) AND (p_team IS NULL OR origin.team_id=p_team)
       AND sdl_rbac_v5.guardian_history_record_allowed(who,p.organization_id,origin.team_id) AND (s.height_cm IS NOT NULL OR s.weight_kg IS NOT NULL))
       AND (p_from IS NULL OR s.session_date>=p_from) AND (p_to IS NULL OR s.session_date<=p_to)
       AND (cursor_date IS NULL OR (s.session_date,'growth'::text,s.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY s.session_date DESC,s.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'measurement'::text AS kind,s.id AS id,s.session_date AS on_date,p.id AS player_id,
       p.organization_id AS organization_id,origin.team_id AS team_id,NULL::timestamptz AS occurred_at,
       jsonb_build_object('metrics',m.metrics,'status','unattested') AS data
     FROM profiles p JOIN public.sessions s ON s.player_id=p.id
     LEFT JOIN LATERAL sdl_rbac_v5.guardian_history_session_origin(s.id,p.id,p.organization_id) origin ON true
     CROSS JOIN LATERAL (SELECT jsonb_strip_nulls(jsonb_build_object(
       'exit_velo',s.exit_velo,'throwing_velo',s.throwing_velo,'sprint_time',s.sprint_time,'broad_jump',s.broad_jump,
       'control_exit_velo',s.control_exit_velo,'attack_angle',s.attack_angle))
       - ARRAY(SELECT a.metric FROM public.sdl_official_statistics a
         WHERE a.session_id=s.id AND a.player_id=p.id AND a.invalidated_at IS NULL
           AND a.source_hash=public.sdl_004_statistics_source_hash(s.id)) AS metrics) m
     WHERE 'measurement'=ANY(kinds) AND (sdl_rbac_v5.current_measurement_session(s.id) AND (p_team IS NULL OR origin.team_id=p_team)
       AND sdl_rbac_v5.guardian_history_record_allowed(who,p.organization_id,origin.team_id) AND m.metrics<>'{}'::jsonb)
       AND (p_from IS NULL OR s.session_date>=p_from) AND (p_to IS NULL OR s.session_date<=p_to)
       AND (cursor_date IS NULL OR (s.session_date,'measurement'::text,s.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY s.session_date DESC,s.id DESC LIMIT p_limit+1)
    UNION ALL
    (SELECT 'video'::text AS kind,v.id AS id,(v.created_at AT TIME ZONE 'UTC')::date AS on_date,p.id AS player_id,
       v.organization_id AS organization_id,NULL::uuid AS team_id,v.created_at AS occurred_at,
       jsonb_build_object('category',v.category,'status',v.status,'source_kind',v.source_kind,
        'enrollment_id',v.enrollment_id,'date_source','submitted_at','recording_date',NULL,
        'private_playback',access.private_playback,'shared_team_id',access.shared_team_id) AS data
     FROM profiles p JOIN public.sdl_video_submissions v ON v.player_id=p.id AND v.organization_id=p.organization_id
        AND v.athlete_id=p_athlete
     CROSS JOIN LATERAL sdl_rbac_v5.guardian_history_video(v.id,p.id,p_team) access
     WHERE 'video'=ANY(kinds) AND ((p_team IS NULL AND access.private_playback) OR access.shared_team_id IS NOT NULL)
       AND (p_from IS NULL OR (v.created_at AT TIME ZONE 'UTC')::date>=p_from) AND (p_to IS NULL OR (v.created_at AT TIME ZONE 'UTC')::date<=p_to)
       AND (cursor_date IS NULL OR ((v.created_at AT TIME ZONE 'UTC')::date,'video'::text,v.id)<(cursor_date,cursor_type,cursor_id))
     ORDER BY (v.created_at AT TIME ZONE 'UTC')::date DESC,v.id DESC LIMIT p_limit+1)
  ), page AS MATERIALIZED (SELECT * FROM edges ORDER BY on_date DESC,kind DESC,id DESC LIMIT p_limit+1),
  visible AS MATERIALIZED (SELECT * FROM page ORDER BY on_date DESC,kind DESC,id DESC LIMIT p_limit)
  SELECT
    coalesce((SELECT jsonb_agg(jsonb_build_object('kind',v.kind,'id',v.id,'date',v.on_date,'occurred_at',v.occurred_at,
      'player_id',v.player_id,'organization_id',v.organization_id,'club_name',o.name,
      'team_id',v.team_id,'team_name',t.name,'season_id',NULL,
      'data',CASE WHEN v.data->>'evidence_video_id' IS NULL THEN v.data-'evidence_video_id'
                  WHEN evidence.private_playback OR evidence.shared_team_id IS NOT NULL THEN
                    v.data||jsonb_build_object('evidence_private_playback',evidence.private_playback,
                      'evidence_shared_team_id',evidence.shared_team_id)
                  ELSE v.data-'evidence_video_id' END) ORDER BY v.on_date DESC,v.kind DESC,v.id DESC)
      FROM visible v LEFT JOIN public.organizations o ON o.id=v.organization_id LEFT JOIN public.teams t ON t.id=v.team_id
      LEFT JOIN LATERAL sdl_rbac_v5.guardian_history_video((v.data->>'evidence_video_id')::uuid,v.player_id,p_team) evidence
        ON v.kind IN ('official','parent')),'[]'::jsonb),
    CASE WHEN (SELECT count(*) FROM page)>p_limit THEN
      (SELECT jsonb_build_object('version',1,'filters',filters,'date',on_date,'kind',kind,'id',id)
       FROM visible ORDER BY on_date,kind,id LIMIT 1)
    END INTO rows,next_key;

  RETURN jsonb_build_object('version',1,'athlete_id',p_athlete,'items',rows,'next_cursor',next_key);
END $$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.guardian_history_record_allowed(uuid,uuid,uuid),
  sdl_rbac_v5.guardian_history_video(uuid,uuid,uuid),
  sdl_rbac_v5.guardian_history_session_origin(uuid,uuid,uuid)
FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_v5_guardian_athletes(uuid,integer),
  public.sdl_v5_guardian_athlete_history(uuid,uuid,uuid,date,date,text[],jsonb,integer)
FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_guardian_athletes(uuid,integer),
  public.sdl_v5_guardian_athlete_history(uuid,uuid,uuid,date,date,text[],jsonb,integer) TO authenticated;

COMMIT;
