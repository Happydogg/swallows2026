-- Staging only. Canonical keys cover concurrent creates and renames.
CREATE UNIQUE INDEX sdl004_active_team_name ON public.teams
 (organization_id,lower(btrim(name))) WHERE status='active';

CREATE TABLE sdl_rbac_v5.team_create_requests(
 actor uuid NOT NULL, request_id uuid NOT NULL, organization_id uuid NOT NULL,
 name text NOT NULL, reason text NOT NULL, team_id uuid NOT NULL,
 PRIMARY KEY(actor,request_id),
 FOREIGN KEY(team_id,organization_id) REFERENCES public.teams(id,organization_id)
);
ALTER TABLE sdl_rbac_v5.team_create_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sdl_rbac_v5.team_create_requests FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION public.sdl_v5_create_team(p_org uuid,p_name text,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 uid uuid:=auth.uid(); t public.teams; prior sdl_rbac_v5.team_create_requests;
 base text; candidate text; created boolean:=false;
BEGIN
 p_name:=btrim(p_name,E' \t\r\n'); p_reason:=btrim(p_reason,E' \t\r\n');
 IF p_request IS NULL OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 120
    OR p_name ~ '[[:cntrl:]]' OR p_name !~ '[^[:space:]]'
    OR p_reason IS NULL OR length(p_reason) NOT BETWEEN 1 AND 500 OR p_reason !~ '[^[:space:]]'
 THEN RAISE EXCEPTION 'Invalid team input' USING ERRCODE='22023'; END IF;
 IF NOT sdl_rbac_v5.is_club_admin(p_org) THEN RAISE EXCEPTION 'Team creation denied' USING ERRCODE='42501'; END IF;
 PERFORM 1 FROM public.organizations WHERE id=p_org AND status='active' FOR UPDATE;
 IF NOT FOUND OR NOT sdl_rbac_v5.is_club_admin(p_org) THEN RAISE EXCEPTION 'Team creation denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO prior FROM sdl_rbac_v5.team_create_requests WHERE actor=uid AND request_id=p_request;
 IF FOUND THEN
   IF (prior.organization_id,prior.name,prior.reason) IS DISTINCT FROM (p_org,p_name,p_reason)
   THEN RAISE EXCEPTION 'Request key already used' USING ERRCODE='PT409'; END IF;
   SELECT * INTO STRICT t FROM public.teams WHERE id=prior.team_id AND organization_id=p_org;
 ELSE
   base:=btrim(left(regexp_replace(lower(p_name),'[^a-z0-9]+','-','g'),80),'-');
   IF base='' THEN base:='team'; END IF;
   candidate:=base;
   IF EXISTS(SELECT FROM public.teams WHERE organization_id=p_org AND slug=candidate) THEN
     candidate:=rtrim(left(base,47),'-')||'-'||replace(gen_random_uuid()::text,'-','');
   END IF;
   INSERT INTO public.teams(organization_id,name,slug,status) VALUES(p_org,p_name,candidate,'active') RETURNING * INTO t;
   INSERT INTO sdl_rbac_v5.team_create_requests VALUES(uid,p_request,p_org,p_name,p_reason,t.id);
   INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
    VALUES(uid,'team_created',p_org,t.id,t.id,p_reason);
   created:=true;
 END IF;
 RETURN jsonb_build_object('schema_version',1,'created',created,'team',
   jsonb_build_object('id',t.id,'organization_id',t.organization_id,'name',t.name,'slug',t.slug,'status',t.status));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Team or request already exists' USING ERRCODE='PT409';
END $$;
REVOKE ALL ON FUNCTION public.sdl_v5_create_team(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_create_team(uuid,text,uuid,text) TO authenticated;

CREATE OR REPLACE FUNCTION public.sdl_v5_team_settings(p_team uuid, p_name text, p_archive boolean, p_reason text, p_case uuid DEFAULT NULL::uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE org uuid;
BEGIN
 p_name:=btrim(p_name,E' \t\r\n');
 IF p_name ~ '[[:cntrl:]]' OR p_name !~ '[^[:space:]]' OR p_reason IS NULL
 OR p_reason !~ '[^[:space:]]' OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Invalid team input' USING ERRCODE='22023'; END IF;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team AND status='active' FOR UPDATE;
 IF org IS NULL OR p_archive IS NULL OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 THEN RAISE EXCEPTION 'Invalid team change' USING ERRCODE='22023'; END IF;
 IF p_case IS NOT NULL AND sdl_rbac_v5.is_platform_admin() THEN
   UPDATE sdl_rbac_v5.verified_cases SET used_at=now() WHERE id=p_case AND scope_id=org AND target_id=p_team
   AND action='team_support' AND used_at IS NULL AND expires_at>now();
   IF NOT FOUND THEN RAISE EXCEPTION 'Verified case required' USING ERRCODE='42501'; END IF;
 ELSIF NOT sdl_rbac_v5.is_club_admin(org) AND (p_archive OR NOT sdl_rbac_v5.has_team_staff_role(p_team,'manager')) THEN
   RAISE EXCEPTION 'Team change denied' USING ERRCODE='42501'; END IF;
 UPDATE public.teams SET name=btrim(p_name),status=CASE WHEN p_archive THEN 'archived' ELSE 'active' END WHERE id=p_team;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN p_archive THEN 'team_archived' ELSE 'team_updated' END,org,p_team,p_case,p_reason);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Team name already exists' USING ERRCODE='PT409';
END;
$function$;
