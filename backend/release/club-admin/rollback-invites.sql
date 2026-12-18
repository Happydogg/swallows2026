-- Disable the staff registration branch and the new public entry points first.
-- Preserve restricted historical data. No change to Auth users or accepted memberships.
CREATE OR REPLACE FUNCTION public.sdl_auth_before_user_created(event jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE mail text:=lower(btrim(event->'user'->>'email')); provider text:=event->'user'->'app_metadata'->>'provider';
BEGIN
 IF mail IS NOT NULL AND length(mail)<=254 AND provider IN('email','google')
 AND coalesce(event->'user'->>'is_anonymous','false')='false'
 AND EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups g
 JOIN sdl_rbac_v5.registration_acceptances a ON a.group_id=g.id AND a.revision=g.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE g.target_email=mail AND a.bound_user IS NULL AND a.expires_at>now() AND sdl_rbac_v5.onboarding_group_valid(g.id))
 THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration requires a valid invitation and current legal acceptance.'));
END; $function$;

CREATE OR REPLACE FUNCTION public.sdl_v5_set_staff(p_scope uuid, p_target uuid, p_role text, p_grant boolean, p_reason text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
DECLARE
 actor uuid := auth.uid();
 org uuid;
 team uuid;
BEGIN
 IF actor IS NULL OR actor=p_target OR p_scope IS NULL OR p_target IS NULL OR p_grant IS NULL
 OR p_role IS NULL OR p_role NOT IN ('club_admin','manager','coach')
 OR p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN
   RAISE EXCEPTION 'Invalid delegation' USING ERRCODE='22023';
 END IF;
 IF p_role='club_admin' THEN org:=p_scope;
 ELSE
   team:=p_scope;
   SELECT organization_id INTO org FROM public.teams WHERE id=team AND status='active';
 END IF;
 -- Serialize v5 role changes within an organization, then recheck actor scope.
 PERFORM 1 FROM public.organizations WHERE id=org AND status='active' FOR UPDATE;
 IF NOT FOUND OR (p_role='club_admin' AND NOT sdl_rbac_v5.is_platform_admin())
 OR (team IS NOT NULL AND NOT sdl_rbac_v5.team_role_gate(team,'assign_'||p_role)) THEN
   RAISE EXCEPTION 'Delegation denied' USING ERRCODE='42501';
 END IF;
 PERFORM 1 FROM public.profiles WHERE id=p_target AND (NOT p_grant OR status='active') FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Ineligible target' USING ERRCODE='42501'; END IF;
 IF p_grant AND NOT EXISTS (SELECT 1 FROM public.organization_memberships
   WHERE organization_id=org AND user_id=p_target AND status='active') AND EXISTS (
   SELECT 1 FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
   WHERE t.organization_id=org AND m.user_id=p_target AND m.role IN ('manager','coach') AND m.status='active') THEN
   RAISE EXCEPTION 'Dormant staff assignment requires review' USING ERRCODE='PT409';
 END IF;
 IF p_role='club_admin' THEN
   IF p_grant THEN
     INSERT INTO public.organization_memberships(organization_id,user_id,role,status)
     VALUES(org,p_target,'admin','active');
   ELSE
     UPDATE public.organization_memberships SET status='revoked',updated_at=now()
     WHERE organization_id=org AND user_id=p_target AND role='admin' AND status='active';
   END IF;
 ELSE
   IF p_grant THEN
     IF NOT EXISTS(SELECT 1 FROM public.organization_memberships
         WHERE organization_id=org AND user_id=p_target AND role IN ('staff','admin') AND status='active') THEN
       -- Never activate dormant assignments in sibling teams or reinstate a restricted account.
       IF EXISTS(SELECT 1 FROM public.organization_memberships WHERE organization_id=org AND user_id=p_target)
       OR EXISTS(SELECT 1 FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
         WHERE t.organization_id=org AND m.user_id=p_target AND m.role IN ('manager','coach') AND m.status='active') THEN
         RAISE EXCEPTION 'Conflicting membership requires review' USING ERRCODE='PT409';
       END IF;
       INSERT INTO public.organization_memberships(organization_id,user_id,role,status)
       VALUES(org,p_target,'staff','active');
       INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason)
       VALUES(actor,'staff_prerequisite_created',org,p_target,p_reason);
     END IF;
     INSERT INTO public.team_memberships(team_id,user_id,role,status)
     VALUES(team,p_target,p_role,'active');
   ELSE
     UPDATE public.team_memberships SET status='revoked',updated_at=now()
     WHERE team_id=team AND user_id=p_target AND role=p_role AND status='active';
   END IF;
 END IF;
 IF NOT FOUND THEN RAISE EXCEPTION 'Role already changed' USING ERRCODE='PT409'; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
 VALUES(actor,p_role||CASE WHEN p_grant THEN '_assigned' ELSE '_removed' END,org,team,p_target,p_reason);
 IF NOT p_grant AND team IS NOT NULL AND EXISTS(
   SELECT 1 FROM sdl_rbac_v5.events WHERE organization_id=org AND target_id=p_target AND action='staff_prerequisite_created')
 AND NOT EXISTS(SELECT 1 FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
   WHERE t.organization_id=org AND m.user_id=p_target AND m.role IN ('manager','coach') AND m.status='active') THEN
   UPDATE public.organization_memberships SET status='revoked',updated_at=now()
   WHERE organization_id=org AND user_id=p_target AND role='staff' AND status='active';
 END IF;
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Existing assignment requires review' USING ERRCODE='PT409';
END;
$function$;

DROP FUNCTION public.sdl_v5_staff_invite_accept(text,integer,text,text);
DROP FUNCTION public.sdl_v5_staff_invite_preview(text);
DROP FUNCTION sdl_rbac_v5.staff_recipient(text);
DROP FUNCTION public.sdl_auth_staff_registration_accept(text,text,text,boolean);
DROP FUNCTION public.sdl_v5_staff_invite_revoke(uuid,integer,text);
DROP FUNCTION public.sdl_v5_staff_invite_rotate(uuid,integer,text);
DROP FUNCTION sdl_rbac_v5.change_staff_invite(uuid,integer,text,boolean);
DROP FUNCTION public.sdl_v5_staff_invite_list(uuid,uuid,integer,uuid);
DROP FUNCTION public.sdl_v5_staff_invite_issue(uuid,text,jsonb,uuid,text);
DROP FUNCTION sdl_rbac_v5.staff_assignments(uuid);
DROP FUNCTION sdl_rbac_v5.staff_invite_valid(uuid);
DROP FUNCTION sdl_rbac_v5.grant_team_staff(uuid,uuid,uuid,uuid,text,text);
UPDATE sdl_rbac_v5.staff_invitations SET revoked_at=now() WHERE revoked_at IS NULL AND redeemed_at IS NULL;
