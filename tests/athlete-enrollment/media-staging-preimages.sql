-- Synthetic schema shims for the pinned v5 fixture. The function bodies below
-- are the read-only staging definitions observed for MEDIA-01.
ALTER TABLE public.sdl_video_submissions ADD COLUMN clean_start boolean NOT NULL DEFAULT false,
  ADD COLUMN archived_at timestamptz;
ALTER TABLE public.sdl_submission_uploads ADD COLUMN clean_start boolean NOT NULL DEFAULT false;
CREATE TABLE sdl_rbac_v5.staging_media_fixtures (
  player_id uuid NOT NULL, enrollment_id uuid NOT NULL, enrollment_generation uuid NOT NULL, authorization_ref text NOT NULL,
  PRIMARY KEY(player_id,enrollment_id,enrollment_generation)
);
CREATE TABLE sdl_rbac_v5.media_team_publications (
  media_id uuid NOT NULL, assignment_id uuid NOT NULL, team_id uuid NOT NULL,
  consent_id uuid NOT NULL, revoked_at timestamptz, published_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(media_id,team_id)
);
CREATE TABLE public.drill_videos (
  id uuid PRIMARY KEY, player_id uuid NOT NULL REFERENCES public.players(id) ON DELETE RESTRICT,
  video_url text, r2_video_key text
);
ALTER TABLE public.drill_videos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.drill_videos FROM PUBLIC,anon,authenticated;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.staging_media_fixture(p_player uuid, p_enrollment uuid, p_generation uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM sdl_rbac_v5.staging_media_fixtures f
 JOIN public.players p ON p.id=f.player_id
 JOIN public.sdl_club_enrollments e ON e.id=f.enrollment_id AND e.generation=f.enrollment_generation
 AND e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id
 WHERE f.player_id=p_player AND f.enrollment_id=p_enrollment AND f.enrollment_generation=p_generation
 AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now()
 AND e.recording_storage_authorized
 AND e.recording_permission_ref=f.authorization_ref);
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.media_access(p_id uuid, p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT p_action='playback' AND sdl_rbac_v5.active_actor() AND EXISTS(
 SELECT 1 FROM public.sdl_video_submissions s
 JOIN public.players p ON p.id=s.player_id AND p.athlete_id=s.athlete_id AND p.organization_id=s.organization_id
 JOIN public.sdl_media_objects m ON m.id=s.id AND m.player_id=p.id
 WHERE s.id=p_id AND s.clean_start IS TRUE AND s.archived_at IS NULL
 AND s.subject_scope<>'multiple'
 AND (s.status IN ('approved','pending') OR (s.status='rejected' AND s.rejected_access_until>now()))
 AND sdl_rbac_v5.staging_media_fixture(s.player_id,s.enrollment_id,s.enrollment_generation)
 AND (sdl_rbac_v5.player_role_gate(p.id,'review_video')
 OR sdl_rbac_v5.has_player_role(p.id,'guardian') OR sdl_rbac_v5.platform_allowed('playback')));
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.media_publishable(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS(SELECT 1 FROM public.sdl_video_submissions s JOIN public.players p ON p.id=s.player_id AND p.athlete_id=s.athlete_id AND p.organization_id=s.organization_id
 JOIN public.sdl_media_objects m ON m.id=s.id AND m.player_id=p.id AND m.object_key='pilot/'||p.id::text||'/'||s.id::text||'.mp4'
 JOIN public.sdl_submission_uploads u ON u.id=s.id AND u.completed AND u.clean_start
 WHERE s.id=p_id AND s.clean_start AND s.archived_at IS NULL AND s.status='approved' AND s.reviewed_by IS NOT NULL AND s.reviewed_by<>s.submitted_by
 AND s.reviewed_at IS NOT NULL AND s.subject_scope='single_athlete' AND s.subject_confirmed_by=s.reviewed_by AND s.subject_confirmed_at IS NOT NULL
 AND sdl_rbac_v5.staging_media_fixture(s.player_id,s.enrollment_id,s.enrollment_generation));
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.active_media_share_consent(p_enrollment uuid, p_generation uuid)
 RETURNS uuid
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT c.id FROM public.sdl_club_consents c
 WHERE c.id=public.sdl_004_active_club_consent(p_enrollment,p_generation)
 AND c.policy_version='sdl004-clubhouse-view-download-v2';
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.media_team_viewer(p_team uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.active_actor() AND EXISTS(SELECT 1 FROM public.teams t JOIN public.organizations o ON o.id=t.organization_id
 WHERE t.id=p_team AND t.status='active' AND o.status='active' AND (
 sdl_rbac_v5.is_club_admin(o.id) OR sdl_rbac_v5.has_team_staff_role(t.id,'coach') OR sdl_rbac_v5.has_team_staff_role(t.id,'manager')
 OR (sdl_rbac_v5.guardian_team_allowed(auth.uid(),o.id,t.id) AND EXISTS(
 SELECT 1 FROM public.team_memberships tm JOIN public.athlete_guardians ag ON ag.user_id=tm.user_id AND ag.status='verified'
 JOIN public.players p ON p.athlete_id=ag.athlete_id AND p.organization_id=o.id
 JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=o.id AND pm.team_id=t.id
 WHERE tm.team_id=t.id AND tm.user_id=auth.uid() AND tm.role='parent' AND tm.status='active' AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=current_date
 AND public.sdl_004_statistics_enrollment(p.id) IS NOT NULL))));
$function$;

CREATE OR REPLACE FUNCTION sdl_rbac_v5.media_shared_visible(p_id uuid, p_team uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.media_team_viewer(p_team) AND sdl_rbac_v5.media_publishable(p_id) AND EXISTS(
 SELECT 1 FROM sdl_rbac_v5.media_team_publications sh JOIN public.sdl_video_submissions s ON s.id=sh.media_id
 JOIN public.player_team_memberships pm ON pm.id=sh.assignment_id AND pm.player_id=s.player_id AND pm.organization_id=s.organization_id AND pm.team_id=sh.team_id
 WHERE sh.media_id=p_id AND sh.team_id=p_team AND sh.revoked_at IS NULL AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=current_date
 AND sh.consent_id=sdl_rbac_v5.active_media_share_consent(s.enrollment_id,s.enrollment_generation)
 AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.guardian_objections ob WHERE ob.athlete_id=s.athlete_id AND ob.organization_id=s.organization_id AND ob.category='video' AND ob.recorded_at>=sh.published_at));
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_authorize_playback(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT sdl_rbac_v5.media_access(p_id,'playback') THEN RETURN false; END IF;
 IF sdl_rbac_v5.platform_allowed('playback') THEN
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 SELECT auth.uid(),'platform_playback_authorized',organization_id,player_id,id,'Private playback' FROM public.sdl_video_submissions WHERE id=p_id;
 END IF;
 RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_authorize_download(p_id uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF NOT sdl_rbac_v5.media_access(p_id,'download') THEN RETURN false; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,player_id,target_id,reason)
 SELECT auth.uid(),'download_authorized',organization_id,player_id,id,'Private media request'
 FROM public.sdl_video_submissions WHERE id=p_id;
 RETURN true;
END;
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_authorize_shared_playback(p_id uuid, p_team uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.media_shared_visible(p_id,p_team);
$function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_authorize_shared_download(p_id uuid, p_team uuid)
 RETURNS boolean
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE recorded integer;
BEGIN
 -- The same predicate as shared playback, including exact bound v2 receipt.
 -- Audit the authorization, not claimed transfer completion. Direct RPC callers
 -- can request authorization but cannot obtain object keys or bytes here.
 IF NOT sdl_rbac_v5.active_actor() OR p_id IS NULL OR p_team IS NULL THEN RETURN false; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,player_id,target_id,reason)
 SELECT auth.uid(),'shared_download_authorized',s.organization_id,sh.team_id,s.player_id,s.id,
 'Option C authorization; consent receipt '||sh.consent_id::text||'; transfer completion not asserted'
 FROM public.sdl_video_submissions s JOIN sdl_rbac_v5.media_team_publications sh ON sh.media_id=s.id AND sh.team_id=p_team
 WHERE s.id=p_id AND sdl_rbac_v5.media_shared_visible(s.id,p_team)
 AND EXISTS(SELECT 1 FROM public.sdl_club_consents c WHERE c.id=sh.consent_id AND c.policy_version='sdl004-clubhouse-view-download-v2'
 AND EXISTS(SELECT 1 FROM public.sdl_club_consent_events ev WHERE ev.consent_id=c.id AND ev.action='accepted' AND ev.actor=c.guardian_id
 AND ev.details->>'view'='true' AND ev.details->>'download'='true' AND ev.details->>'synthetic_fixture'='true'));
 GET DIAGNOSTICS recorded=ROW_COUNT;
 RETURN recorded=1;
END;$function$;

CREATE OR REPLACE FUNCTION public.sdl_004_submission_can_read(p_submission_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.media_access(p_submission_id,'playback');
$function$;

REVOKE ALL ON FUNCTION public.sdl_v5_authorize_shared_playback(uuid,uuid),
  public.sdl_v5_authorize_shared_download(uuid,uuid) FROM PUBLIC,anon,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_authorize_shared_playback(uuid,uuid),
  public.sdl_v5_authorize_shared_download(uuid,uuid) TO authenticated;
