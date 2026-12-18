-- Disposable PGlite only. Minimal synthetic tables and Auth context.
-- The v5 session, discovery and history functions below mirror the reviewed staging definitions.
CREATE ROLE anon;
CREATE ROLE authenticated;
CREATE ROLE service_role;
CREATE ROLE supabase_auth_admin;
CREATE SCHEMA auth;
CREATE SCHEMA sdl_rbac_v5;
CREATE SCHEMA extensions;
CREATE EXTENSION pgcrypto SCHEMA extensions;
CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql STABLE AS $$ SELECT current_setting('request.jwt.claims',true)::jsonb $$;
CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT (auth.jwt()->>'sub')::uuid $$;
CREATE TABLE auth.users(id uuid PRIMARY KEY,email text UNIQUE,email_confirmed_at timestamptz DEFAULT now(),is_anonymous boolean DEFAULT false,deleted_at timestamptz,banned_until timestamptz);
CREATE TABLE auth.sessions(id uuid PRIMARY KEY,user_id uuid,not_after timestamptz);
CREATE TABLE public.profiles(id uuid PRIMARY KEY REFERENCES auth.users,display_name text,status text DEFAULT 'active',created_at timestamptz DEFAULT now());
CREATE TABLE public.organizations(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),name text NOT NULL,slug text UNIQUE NOT NULL CHECK(length(slug)<=80 AND slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),status text DEFAULT 'active');
CREATE TABLE public.teams(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),organization_id uuid REFERENCES public.organizations,name text,slug text,status text DEFAULT 'active', UNIQUE(organization_id,slug), UNIQUE(id,organization_id));
CREATE TABLE public.organization_memberships(organization_id uuid REFERENCES public.organizations,user_id uuid REFERENCES public.profiles,role text,status text,updated_at timestamptz,PRIMARY KEY(organization_id,user_id,role));
CREATE TABLE public.team_memberships(team_id uuid REFERENCES public.teams,user_id uuid REFERENCES public.profiles,role text,status text,updated_at timestamptz,PRIMARY KEY(team_id,user_id,role));
CREATE TABLE public.players(id uuid DEFAULT gen_random_uuid(),organization_id uuid,athlete_id uuid);
CREATE TABLE public.athlete_guardians(athlete_id uuid DEFAULT gen_random_uuid(),user_id uuid,status text);
CREATE TABLE public.player_team_memberships(player_id uuid,organization_id uuid,team_id uuid,status text,start_date date,end_date date);
CREATE TABLE public.sdl_club_enrollments(athlete_id uuid,organization_id uuid,status text,started_at timestamptz,ended_at timestamptz);
CREATE TABLE sdl_rbac_v5.local_restrictions(guardian uuid,organization_id uuid,team_id uuid);
CREATE TABLE sdl_rbac_v5.platform_admin_grants(user_id uuid PRIMARY KEY,granted_at timestamptz DEFAULT now(),revoked_at timestamptz);
CREATE TABLE sdl_rbac_v5.events(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,occurred_at timestamptz DEFAULT now(),actor uuid,action text,reason text,player_id uuid,team_id uuid,organization_id uuid,target_id uuid);
CREATE TABLE sdl_rbac_v5.event_teams(team_id uuid,event_id bigint);
CREATE TABLE sdl_rbac_v5.account_legal_receipts(user_id uuid,notice_version text,notice_digest text,accepted_at timestamptz,PRIMARY KEY(user_id,notice_version));
CREATE TABLE sdl_rbac_v5.onboarding_notices(version text PRIMARY KEY,digest text,active boolean);
INSERT INTO sdl_rbac_v5.onboarding_notices VALUES('fixture','test-digest',true);
CREATE TABLE sdl_rbac_v5.onboarding_groups(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),target_email text,revision int);
CREATE TABLE sdl_rbac_v5.registration_acceptances(group_id uuid,revision int,notice_version text,notice_digest text,bound_user uuid,expires_at timestamptz);
-- Model only the existing guardian eligibility result. Do not replay historical deployment bundles.
CREATE FUNCTION sdl_rbac_v5.onboarding_group_valid(uuid) RETURNS boolean LANGUAGE sql AS $$ SELECT true $$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.session_exists()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT (SELECT auth.uid()) IS NOT NULL AND EXISTS (
   SELECT 1 FROM auth.sessions s WHERE s.user_id=(SELECT auth.uid())
   AND s.id=CASE WHEN auth.jwt()->>'session_id' ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
     THEN (auth.jwt()->>'session_id')::uuid END
   AND (s.not_after IS NULL OR s.not_after>now()));
$function$;
CREATE OR REPLACE FUNCTION public.sdl_004_session_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.session_exists() AND EXISTS(
   SELECT 1 FROM public.profiles WHERE id=auth.uid() AND status='active');
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.active_actor()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT coalesce(public.sdl_004_session_active(),false)
 AND EXISTS (SELECT 1 FROM public.profiles p
             WHERE p.id=(SELECT auth.uid()) AND p.status='active');
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.csv_requested()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS (
     SELECT 1 FROM regexp_split_to_table(lower(coalesce(
       nullif(current_setting('request.headers',true),'')::jsonb->>'accept','')), ',') AS media_type
     WHERE btrim(split_part(media_type,';',1)) IN ('text/csv','application/csv','text/*')
   );
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.platform_grant_active()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.active_actor() AND EXISTS (
   SELECT 1 FROM sdl_rbac_v5.platform_admin_grants g
   WHERE g.user_id=auth.uid() AND g.granted_at<=now() AND g.revoked_at IS NULL);
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.platform_allowed(p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.platform_grant_active() AND CASE
 WHEN p_action='playback' THEN coalesce(auth.jwt()->>'aal' IN ('aal1','aal2'),false)
 WHEN p_action='view' THEN coalesce(auth.jwt()->>'aal'='aal2' OR (
   auth.jwt()->>'aal'='aal1' AND NOT sdl_rbac_v5.csv_requested()),false)
 WHEN p_action IN ('download','export','sensitive_write') THEN coalesce(auth.jwt()->>'aal'='aal2',false)
 ELSE false END;
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.is_platform_admin()
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.platform_allowed('sensitive_write');
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.is_club_admin(p_org uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.active_actor() AND EXISTS (
 SELECT 1 FROM public.organization_memberships m
 JOIN public.organizations o ON o.id=m.organization_id
 WHERE m.user_id=(SELECT auth.uid()) AND m.organization_id=p_org
 AND m.role='admin' AND m.status='active' AND o.status='active');
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.has_team_staff_role(p_team uuid, p_role text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT sdl_rbac_v5.active_actor() AND EXISTS (
 SELECT 1 FROM public.teams t
 JOIN public.organizations o ON o.id=t.organization_id
 JOIN public.team_memberships tm ON tm.team_id=t.id
 JOIN public.organization_memberships om ON om.organization_id=t.organization_id
 AND om.user_id=tm.user_id
 WHERE t.id=p_team AND t.status='active' AND o.status='active'
 AND tm.user_id=(SELECT auth.uid()) AND tm.status='active'
 AND p_role IN ('manager','coach') AND tm.role=p_role
 AND om.status='active' AND om.role IN ('staff','admin'));
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.team_role_gate(p_team uuid, p_action text)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT EXISTS (SELECT 1 FROM public.teams t
 WHERE t.id=p_team AND t.status='active' AND CASE p_action
 WHEN 'assign_manager' THEN sdl_rbac_v5.is_club_admin(t.organization_id)
 WHEN 'assign_coach' THEN sdl_rbac_v5.is_club_admin(t.organization_id)
                         OR sdl_rbac_v5.has_team_staff_role(t.id,'manager')
 WHEN 'manage_roster' THEN sdl_rbac_v5.is_club_admin(t.organization_id)
                         OR sdl_rbac_v5.has_team_staff_role(t.id,'manager')
 ELSE false END);
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.guardian_team_allowed(p_user uuid, p_org uuid, p_team uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.local_restrictions r WHERE r.guardian=p_user AND r.organization_id=p_org
 AND (r.team_id IS NULL OR r.team_id=p_team));
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.discovery_team_roles()
 RETURNS TABLE(organization_id uuid, team_id uuid, scope_role text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT t.organization_id,t.id,r.role
 FROM public.teams t JOIN public.organizations o ON o.id=t.organization_id
 CROSS JOIN LATERAL (VALUES ('platform_admin'),('club_admin'),('manager'),('coach'),('guardian')) r(role)
 WHERE sdl_rbac_v5.active_actor() AND t.status='active' AND o.status='active'
 AND CASE r.role
 WHEN 'platform_admin' THEN sdl_rbac_v5.platform_allowed('view')
 WHEN 'club_admin' THEN sdl_rbac_v5.is_club_admin(t.organization_id)
 WHEN 'manager' THEN sdl_rbac_v5.has_team_staff_role(t.id,'manager')
 WHEN 'coach' THEN sdl_rbac_v5.has_team_staff_role(t.id,'coach')
 WHEN 'guardian' THEN sdl_rbac_v5.guardian_team_allowed(auth.uid(),o.id,t.id)
  AND EXISTS(SELECT 1 FROM public.team_memberships tm WHERE tm.team_id=t.id AND tm.user_id=auth.uid() AND tm.role='parent' AND tm.status='active')
  AND EXISTS(SELECT 1 FROM public.athlete_guardians g
   JOIN public.players p ON p.athlete_id=g.athlete_id AND p.organization_id=o.id
   JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=o.id AND pm.team_id=t.id
   JOIN public.sdl_club_enrollments e ON e.athlete_id=p.athlete_id AND e.organization_id=o.id
   WHERE g.user_id=auth.uid() AND g.status='verified' AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE
   AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now())
 ELSE false END;
$function$;
CREATE OR REPLACE FUNCTION sdl_rbac_v5.discovery_org_roles()
 RETURNS TABLE(organization_id uuid, scope_role text)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 SELECT o.id,'club_admin'::text FROM public.organizations o WHERE sdl_rbac_v5.is_club_admin(o.id)
 UNION SELECT o.id,'platform_admin'::text FROM public.organizations o WHERE o.status='active' AND sdl_rbac_v5.platform_allowed('view')
 UNION SELECT x.organization_id,x.scope_role FROM sdl_rbac_v5.discovery_team_roles() x;
$function$;
CREATE OR REPLACE FUNCTION public.sdl_v5_account_context()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE result jsonb; pa boolean;
BEGIN
 IF NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Active session required' USING ERRCODE='42501'; END IF;
 pa:=sdl_rbac_v5.platform_allowed('view');
 -- Explicit failure rather than silently truncating a large account's scope.
 IF (SELECT count(*) FROM (SELECT DISTINCT x.team_id FROM sdl_rbac_v5.discovery_team_roles() x)y)>500
 OR (SELECT count(*) FROM (SELECT DISTINCT x.organization_id FROM sdl_rbac_v5.discovery_org_roles() x)y)>500 THEN
  RAISE EXCEPTION 'Account scope exceeds discovery limit' USING ERRCODE='54000';
 END IF;
 SELECT jsonb_build_object(
  'version',1,'user_id',auth.uid(),
  'roles',coalesce((SELECT jsonb_agg(role ORDER BY role) FROM (
   SELECT DISTINCT x.scope_role AS role FROM sdl_rbac_v5.discovery_org_roles() x
   UNION SELECT 'guardian' WHERE EXISTS(SELECT 1 FROM public.athlete_guardians g WHERE g.user_id=auth.uid() AND g.status='verified')
   UNION SELECT 'platform_admin' WHERE pa
  ) roles),'[]'::jsonb),
  'direct_memberships',jsonb_build_object(
    'organizations',coalesce((SELECT jsonb_agg(jsonb_build_object('organization_id',m.organization_id,'role',m.role) ORDER BY m.organization_id,m.role)
     FROM public.organization_memberships m JOIN public.organizations o ON o.id=m.organization_id WHERE m.user_id=auth.uid() AND m.status='active' AND o.status='active'),'[]'::jsonb),
    'teams',coalesce((SELECT jsonb_agg(jsonb_build_object('team_id',m.team_id,'role',m.role) ORDER BY m.team_id,m.role)
     FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id JOIN public.organizations o ON o.id=t.organization_id WHERE m.user_id=auth.uid() AND m.status='active' AND t.status='active' AND o.status='active'),'[]'::jsonb),
    'guardian_links',(SELECT count(*) FROM public.athlete_guardians g WHERE g.user_id=auth.uid() AND g.status='verified')),
  'organizations',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id) FROM (
    SELECT o.id,o.name,array_agg(x.scope_role ORDER BY x.scope_role) AS roles FROM sdl_rbac_v5.discovery_org_roles() x JOIN public.organizations o ON o.id=x.organization_id GROUP BY o.id,o.name
   )q),'[]'::jsonb),
  'teams',coalesce((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.name,q.id) FROM (
    SELECT t.id,t.organization_id,t.name,array_agg(x.scope_role ORDER BY x.scope_role) AS roles FROM sdl_rbac_v5.discovery_team_roles() x JOIN public.teams t ON t.id=x.team_id GROUP BY t.id,t.organization_id,t.name
   )q),'[]'::jsonb),
  'platform',jsonb_build_object('view',pa,'export',sdl_rbac_v5.platform_allowed('export'),'sensitive_write',sdl_rbac_v5.platform_allowed('sensitive_write'))
 ) INTO result;
 IF pa THEN INSERT INTO sdl_rbac_v5.events(actor,action,reason) VALUES(auth.uid(),'account_context_view','Platform account scope discovery'); END IF;
 RETURN result;
END;
$function$;
CREATE OR REPLACE FUNCTION public.sdl_v5_audit_history(p_scope text, p_id uuid, p_before bigint DEFAULT NULL::bigint, p_limit integer DEFAULT 50)
 RETURNS TABLE(id bigint, occurred_at timestamp with time zone, action text, actor uuid, player_id uuid, target_id uuid)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid page size' USING ERRCODE='22023'; END IF;
 IF NOT sdl_rbac_v5.active_actor() OR NOT COALESCE(CASE p_scope
 WHEN 'platform' THEN p_id IS NULL AND sdl_rbac_v5.platform_allowed('view')
 WHEN 'club' THEN sdl_rbac_v5.is_club_admin(p_id)
 WHEN 'team' THEN sdl_rbac_v5.has_team_staff_role(p_id,'manager')
 WHEN 'own' THEN p_id=auth.uid()
 WHEN 'downloads' THEN sdl_rbac_v5.has_player_role(p_id,'guardian')
 ELSE false END,false) THEN RAISE EXCEPTION 'Audit access denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT e.id,e.occurred_at,e.action,CASE WHEN p_scope<>'downloads' THEN e.actor END,e.player_id,e.target_id
 FROM sdl_rbac_v5.events e WHERE (p_before IS NULL OR e.id<p_before) AND CASE p_scope
 WHEN 'platform' THEN true WHEN 'club' THEN e.organization_id=p_id WHEN 'team' THEN e.team_id=p_id OR EXISTS(SELECT 1 FROM sdl_rbac_v5.event_teams et WHERE et.team_id=p_id AND et.event_id=e.id)
 WHEN 'own' THEN e.actor=auth.uid() AND (sdl_rbac_v5.has_team_staff_role(e.team_id,'coach') OR sdl_rbac_v5.has_player_role(e.player_id,'coach'))
 WHEN 'downloads' THEN e.action='download_authorized' AND e.player_id=p_id ELSE false END
 ORDER BY e.id DESC LIMIT p_limit;
 IF p_scope='platform' THEN
 INSERT INTO sdl_rbac_v5.events(actor,action,reason) VALUES(auth.uid(),'audit_access','Platform history page');
 END IF;
END;
$function$;
-- Unused download/own branches in the history function deny all player access.
CREATE FUNCTION sdl_rbac_v5.has_player_role(uuid,text) RETURNS boolean LANGUAGE sql AS $$ SELECT false $$;
