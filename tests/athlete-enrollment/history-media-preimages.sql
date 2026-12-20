-- The pinned v5 fixture predates shared-media v2. Model the dependency's
-- eligibility here. The private playback and download regression uses v5 itself.
CREATE TABLE sdl_rbac_v5.media_team_publications (
  media_id uuid NOT NULL, assignment_id uuid NOT NULL, team_id uuid NOT NULL,
  consent_id uuid NOT NULL, revoked_at timestamptz, PRIMARY KEY(media_id,team_id)
);
CREATE FUNCTION sdl_rbac_v5.media_shared_visible(p_id uuid,p_team uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
  SELECT EXISTS (
    SELECT FROM sdl_rbac_v5.media_team_publications pub
    JOIN public.sdl_video_submissions v ON v.id=pub.media_id AND v.status='approved'
    JOIN public.player_team_memberships m ON m.id=pub.assignment_id AND m.player_id=v.player_id
      AND m.team_id=pub.team_id AND m.organization_id=v.organization_id
      AND m.status='active' AND m.end_date IS NULL AND m.start_date<=current_date
    JOIN public.team_memberships tm ON tm.team_id=pub.team_id AND tm.user_id=auth.uid()
      AND tm.status='active' AND tm.role IN ('parent','coach','manager')
    WHERE pub.media_id=p_id AND pub.team_id=p_team AND pub.revoked_at IS NULL
      AND pub.consent_id=public.sdl_004_active_club_consent(v.enrollment_id,v.enrollment_generation)
  );
$$;
