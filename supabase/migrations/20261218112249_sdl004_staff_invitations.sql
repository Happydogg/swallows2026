-- Private invitation data. The public surface is limited to the RPCs below.
CREATE TABLE sdl_rbac_v5.staff_invitations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 issued_by uuid NOT NULL REFERENCES public.profiles(id),
 issuer_capacity text NOT NULL CHECK(issuer_capacity IN ('club_admin','manager')),
 target_email text NOT NULL CHECK(length(target_email)<=254 AND target_email=lower(btrim(target_email))),
 request_id uuid NOT NULL, reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 token_hash text UNIQUE NOT NULL, revision integer NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 5),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '72 hours',
 last_rotated_at timestamptz, revoked_at timestamptz, redeemed_at timestamptz, redeemed_by uuid REFERENCES public.profiles(id),
 UNIQUE(issued_by,request_id), UNIQUE(id,organization_id),
 CHECK((redeemed_at IS NULL)=(redeemed_by IS NULL)),
 CHECK(redeemed_by IS DISTINCT FROM issued_by AND (revoked_at IS NULL OR redeemed_at IS NULL))
);
CREATE INDEX staff_invite_listing ON sdl_rbac_v5.staff_invitations(organization_id,id);
CREATE INDEX staff_invite_rate ON sdl_rbac_v5.staff_invitations(issued_by,created_at);
CREATE INDEX staff_invite_recipient ON sdl_rbac_v5.staff_invitations(target_email) WHERE revoked_at IS NULL AND redeemed_at IS NULL;

CREATE TABLE sdl_rbac_v5.staff_invitation_assignments(
 invitation_id uuid NOT NULL, organization_id uuid NOT NULL, team_id uuid NOT NULL,
 role text NOT NULL CHECK(role IN ('coach','manager')),
 PRIMARY KEY(invitation_id,team_id,role),
 FOREIGN KEY(invitation_id,organization_id) REFERENCES sdl_rbac_v5.staff_invitations(id,organization_id),
 FOREIGN KEY(team_id,organization_id) REFERENCES public.teams(id,organization_id)
);
-- Registration receipt is separate from child and guardian onboarding.
CREATE TABLE sdl_rbac_v5.staff_registration_receipts(
 invitation_id uuid NOT NULL REFERENCES sdl_rbac_v5.staff_invitations(id),
 revision integer NOT NULL, secret_hash text PRIMARY KEY, accepted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, notice_version text NOT NULL, notice_digest text NOT NULL,
 bound_user uuid REFERENCES public.profiles(id)
);
CREATE INDEX staff_receipt_invitation ON sdl_rbac_v5.staff_registration_receipts(invitation_id,revision);
ALTER TABLE sdl_rbac_v5.staff_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.staff_invitation_assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.staff_registration_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sdl_rbac_v5.staff_invitations,sdl_rbac_v5.staff_invitation_assignments,sdl_rbac_v5.staff_registration_receipts FROM PUBLIC,anon,authenticated,service_role;

-- Call only after a verified direct grant or an invitation's locked scope checks.
CREATE FUNCTION sdl_rbac_v5.grant_team_staff(p_actor uuid,p_org uuid,p_team uuid,p_target uuid,p_role text,p_reason text)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF p_actor IS NULL OR p_actor=p_target OR p_role IS NULL OR p_role NOT IN ('coach','manager')
   OR NOT EXISTS(SELECT FROM public.teams WHERE id=p_team AND organization_id=p_org AND status='active' FOR SHARE)
 THEN RAISE EXCEPTION 'Invalid staff scope' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND user_id=p_target AND role IN ('staff','admin') AND status='active') THEN
   IF EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND user_id=p_target)
    OR EXISTS(SELECT FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
       WHERE t.organization_id=p_org AND m.user_id=p_target AND m.role IN ('manager','coach') AND m.status='active')
   THEN RAISE EXCEPTION 'Conflicting membership requires review' USING ERRCODE='PT409'; END IF;
   INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES(p_org,p_target,'staff','active');
   INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason)
    VALUES(p_actor,'staff_prerequisite_created',p_org,p_target,p_reason);
 END IF;
 INSERT INTO public.team_memberships(team_id,user_id,role,status) VALUES(p_team,p_target,p_role,'active');
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Existing assignment requires review' USING ERRCODE='PT409';
END $$;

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
     PERFORM sdl_rbac_v5.grant_team_staff(actor,org,team,p_target,p_role,p_reason);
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

-- Recheck the original issuer's actual authority, independent of the recipient's JWT.
CREATE FUNCTION sdl_rbac_v5.staff_invite_valid(p_id uuid)
RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM sdl_rbac_v5.staff_invitations i
 JOIN public.organizations o ON o.id=i.organization_id AND o.status='active'
 JOIN public.profiles p ON p.id=i.issued_by AND p.status='active'
 JOIN auth.users u ON u.id=p.id AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
 WHERE i.id=p_id AND i.revoked_at IS NULL AND i.redeemed_at IS NULL AND i.expires_at>now()
 AND lower(u.email)<>i.target_email
 AND EXISTS(SELECT FROM public.organization_memberships m WHERE m.user_id=i.issued_by AND m.organization_id=i.organization_id
  AND m.status='active' AND (m.role='admin' OR (i.issuer_capacity='manager' AND m.role='staff')))
 AND EXISTS(SELECT FROM sdl_rbac_v5.staff_invitation_assignments WHERE invitation_id=i.id)
 AND NOT EXISTS(SELECT FROM sdl_rbac_v5.staff_invitation_assignments a JOIN public.teams t ON t.id=a.team_id
  WHERE a.invitation_id=i.id AND (t.status<>'active' OR t.organization_id<>i.organization_id OR
   (i.issuer_capacity='manager' AND (a.role<>'coach' OR NOT EXISTS(
    SELECT FROM public.team_memberships m WHERE m.user_id=i.issued_by AND m.team_id=t.id AND m.role='manager' AND m.status='active'))))));
$$;

CREATE FUNCTION sdl_rbac_v5.staff_assignments(p_id uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_agg(jsonb_build_object('team_id',a.team_id,'name',t.name,'role',a.role) ORDER BY a.team_id,a.role)
 FROM sdl_rbac_v5.staff_invitation_assignments a JOIN public.teams t ON t.id=a.team_id WHERE a.invitation_id=p_id;
$$;

CREATE FUNCTION public.sdl_v5_staff_invite_issue(p_org uuid,p_email text,p_assignments jsonb,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); ca boolean; a record; tok text; i sdl_rbac_v5.staff_invitations;
BEGIN
 IF NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Sign in required' USING ERRCODE='42501'; END IF;
 p_email:=lower(btrim(p_email)); p_reason:=btrim(p_reason);
 IF p_request IS NULL OR p_email IS NULL OR length(p_email)>254 OR p_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 OR p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR length(p_reason) NOT BETWEEN 1 AND 500
 OR jsonb_typeof(p_assignments) IS DISTINCT FROM 'array' THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023'; END IF;
 IF jsonb_array_length(p_assignments) NOT BETWEEN 1 AND 10 OR EXISTS(
 SELECT FROM jsonb_array_elements(p_assignments) x WHERE jsonb_typeof(x)<>'object'
 OR (x->>'role') IS NULL OR x->>'role' NOT IN ('coach','manager') OR (x->>'team_id') IS NULL
 OR x->>'team_id' !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$')
 THEN RAISE EXCEPTION 'Invalid assignments' USING ERRCODE='22023'; END IF;
 IF EXISTS(SELECT FROM jsonb_to_recordset(p_assignments) x(team_id uuid,role text) GROUP BY team_id,role HAVING count(*)>1)
 THEN RAISE EXCEPTION 'Duplicate assignments' USING ERRCODE='22023'; END IF;
 IF NOT EXISTS(SELECT FROM auth.users WHERE id=uid AND lower(email)<>p_email AND deleted_at IS NULL AND NOT is_anonymous)
 THEN RAISE EXCEPTION 'Invalid recipient' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('sdl-staff-issue:'||uid,0));
 ca:=sdl_rbac_v5.is_club_admin(p_org);
 FOR a IN SELECT * FROM jsonb_to_recordset(p_assignments) x(team_id uuid,role text) ORDER BY team_id,role LOOP
  IF NOT sdl_rbac_v5.team_role_gate(a.team_id,'assign_'||a.role) OR NOT EXISTS(
   SELECT FROM public.teams WHERE id=a.team_id AND organization_id=p_org AND status='active' FOR SHARE)
  THEN RAISE EXCEPTION 'Invitation denied' USING ERRCODE='42501'; END IF;
 END LOOP;
 IF (SELECT count(*) FROM sdl_rbac_v5.staff_invitations WHERE issued_by=uid AND created_at>now()-interval '1 hour')>=20
 THEN RAISE EXCEPTION 'Try again later' USING ERRCODE='PT429'; END IF;
 IF EXISTS(SELECT FROM sdl_rbac_v5.staff_invitations g JOIN sdl_rbac_v5.staff_invitation_assignments x ON x.invitation_id=g.id
  JOIN jsonb_to_recordset(p_assignments) y(team_id uuid,role text) ON y.team_id=x.team_id AND y.role=x.role
  WHERE g.issued_by=uid AND g.target_email=p_email AND g.organization_id=p_org AND sdl_rbac_v5.staff_invite_valid(g.id))
 THEN RAISE EXCEPTION 'Refresh pending invitations' USING ERRCODE='PT409'; END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO sdl_rbac_v5.staff_invitations(organization_id,issued_by,issuer_capacity,target_email,request_id,reason,token_hash)
 VALUES(p_org,uid,CASE WHEN ca THEN 'club_admin' ELSE 'manager' END,p_email,p_request,p_reason,encode(extensions.digest(tok,'sha256'),'hex')) RETURNING * INTO i;
 INSERT INTO sdl_rbac_v5.staff_invitation_assignments SELECT i.id,p_org,x.team_id,x.role FROM jsonb_to_recordset(p_assignments) x(team_id uuid,role text);
 IF NOT sdl_rbac_v5.staff_invite_valid(i.id) THEN RAISE EXCEPTION 'Invalid issuer' USING ERRCODE='42501'; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason) VALUES(uid,'staff_invite_issued',p_org,i.id,p_reason);
 RETURN jsonb_build_object('id',i.id,'schema_version',1,'status','pending','email',p_email,'token',tok,'revision',1,'expires_at',i.expires_at,'assignment_count',jsonb_array_length(p_assignments));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Refresh before replacing invitation' USING ERRCODE='PT409';
END $$;

CREATE FUNCTION public.sdl_v5_staff_invite_list(p_org uuid,p_team uuid DEFAULT NULL,p_limit integer DEFAULT 25,p_cursor uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE ca boolean:=sdl_rbac_v5.is_club_admin(p_org); entries jsonb;
BEGIN
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR
 (NOT ca AND (p_team IS NULL OR NOT sdl_rbac_v5.has_team_staff_role(p_team,'manager')))
 OR (p_team IS NOT NULL AND NOT EXISTS(SELECT FROM public.teams WHERE id=p_team AND organization_id=p_org AND status='active'))
 THEN RAISE EXCEPTION 'Invitation list denied' USING ERRCODE='42501'; END IF;
 SELECT coalesce(jsonb_agg(to_jsonb(q) ORDER BY q.id),'[]'::jsonb) INTO entries FROM (
  SELECT i.id,i.revision,i.created_at,i.expires_at,i.target_email AS email,
   i.issued_by=auth.uid() AS own_invitation,sdl_rbac_v5.staff_assignments(i.id) assignments,
   CASE WHEN i.redeemed_at IS NOT NULL THEN 'accepted' WHEN i.revoked_at IS NOT NULL THEN 'revoked'
    WHEN i.expires_at<=now() THEN 'expired' WHEN NOT sdl_rbac_v5.staff_invite_valid(i.id) THEN 'invalidated' ELSE 'pending' END status
  FROM sdl_rbac_v5.staff_invitations i WHERE i.organization_id=p_org AND (p_cursor IS NULL OR i.id>p_cursor)
  AND (p_team IS NULL OR EXISTS(SELECT FROM sdl_rbac_v5.staff_invitation_assignments WHERE invitation_id=i.id AND team_id=p_team))
  AND (ca OR (i.issued_by=auth.uid() AND i.issuer_capacity='manager' AND NOT EXISTS(
   SELECT FROM sdl_rbac_v5.staff_invitation_assignments a WHERE a.invitation_id=i.id AND NOT sdl_rbac_v5.has_team_staff_role(a.team_id,'manager'))))
  ORDER BY i.id LIMIT p_limit+1) q;
 RETURN jsonb_build_object('schema_version',1,'organization_id',p_org,
 'invitations',entries-p_limit,'next_cursor',CASE WHEN jsonb_array_length(entries)>p_limit THEN entries->(p_limit-1)->>'id' END);
END $$;

CREATE FUNCTION sdl_rbac_v5.change_staff_invite(p_id uuid,p_revision integer,p_reason text,p_rotate boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i sdl_rbac_v5.staff_invitations; tok text; uid uuid:=auth.uid();
BEGIN
 IF NOT sdl_rbac_v5.active_actor() THEN RAISE EXCEPTION 'Invite denied' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500
 THEN RAISE EXCEPTION 'Invalid reason' USING ERRCODE='22023'; END IF;
 SELECT * INTO i FROM sdl_rbac_v5.staff_invitations WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR (p_rotate AND i.issued_by<>uid) OR
  (NOT sdl_rbac_v5.is_club_admin(i.organization_id) AND
    (i.issued_by<>uid OR i.issuer_capacity<>'manager' OR EXISTS(SELECT FROM sdl_rbac_v5.staff_invitation_assignments a
      WHERE a.invitation_id=i.id AND NOT sdl_rbac_v5.has_team_staff_role(a.team_id,'manager'))))
 THEN RAISE EXCEPTION 'Invitation denied' USING ERRCODE='42501'; END IF;
 IF i.revision IS DISTINCT FROM p_revision OR i.revoked_at IS NOT NULL OR i.redeemed_at IS NOT NULL
 THEN RAISE EXCEPTION 'Refresh invitation' USING ERRCODE='PT409'; END IF;
 IF p_rotate THEN
   IF NOT sdl_rbac_v5.staff_invite_valid(i.id) THEN RAISE EXCEPTION 'Issue a new invitation' USING ERRCODE='PT410'; END IF;
   IF i.revision>=5 OR i.last_rotated_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Resend limit' USING ERRCODE='PT429'; END IF;
   tok:=encode(extensions.gen_random_bytes(32),'hex');
   UPDATE sdl_rbac_v5.staff_invitations SET token_hash=encode(extensions.digest(tok,'sha256'),'hex'),revision=revision+1,last_rotated_at=now()
    WHERE id=p_id RETURNING * INTO i;
 ELSE
   UPDATE sdl_rbac_v5.staff_invitations SET revoked_at=now() WHERE id=p_id;
 END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason)
 VALUES(uid,CASE WHEN p_rotate THEN 'staff_invite_rotated' ELSE 'staff_invite_revoked' END,i.organization_id,i.id,p_reason);
 RETURN jsonb_build_object('id',i.id,'revision',i.revision,'schema_version',1) ||
  CASE WHEN p_rotate THEN jsonb_build_object('token',tok,'email',i.target_email,'expires_at',i.expires_at,'status','pending')
   ELSE '{"status":"revoked"}'::jsonb END;
END $$;
CREATE FUNCTION public.sdl_v5_staff_invite_rotate(p_id uuid,p_revision integer,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sdl_rbac_v5.change_staff_invite(p_id,p_revision,p_reason,true);
$$;
CREATE FUNCTION public.sdl_v5_staff_invite_revoke(p_id uuid,p_revision integer,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sdl_rbac_v5.change_staff_invite(p_id,p_revision,p_reason,false);
$$;

CREATE FUNCTION public.sdl_auth_staff_registration_accept(p_token text,p_version text,p_digest text,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.staff_invitations; secret text; expiry timestamptz;
BEGIN
 IF p_accept IS DISTINCT FROM true OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM sdl_rbac_v5.staff_invitations WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND OR NOT sdl_rbac_v5.staff_invite_valid(i.id) THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM sdl_rbac_v5.onboarding_notices WHERE active AND version=p_version AND digest=p_digest FOR SHARE)
 THEN RAISE EXCEPTION 'Refresh notice' USING ERRCODE='PT409'; END IF;
 IF (SELECT count(*) FROM sdl_rbac_v5.staff_registration_receipts WHERE invitation_id=i.id AND accepted_at>now()-interval '1 hour')>=10
 THEN RAISE EXCEPTION 'Try again later' USING ERRCODE='PT429'; END IF;
 secret:=encode(extensions.gen_random_bytes(32),'hex');
 expiry:=least(now()+interval '30 minutes',i.expires_at);
 INSERT INTO sdl_rbac_v5.staff_registration_receipts(invitation_id,revision,secret_hash,expires_at,notice_version,notice_digest)
 VALUES(i.id,i.revision,encode(extensions.digest(secret,'sha256'),'hex'),expiry,p_version,p_digest);
 RETURN jsonb_build_object('acceptance_token',secret,'expires_at',expiry);
END $$;

-- Only Club Admin invitations can open external registration. Manager invitations
-- require an existing SDL identity. Preserve the guardian branch verbatim.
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
 AND (EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_groups g
 JOIN sdl_rbac_v5.registration_acceptances a ON a.group_id=g.id AND a.revision=g.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE g.target_email=mail AND a.bound_user IS NULL AND a.expires_at>now() AND sdl_rbac_v5.onboarding_group_valid(g.id))
 OR EXISTS(
 SELECT FROM sdl_rbac_v5.staff_invitations i
 JOIN sdl_rbac_v5.staff_registration_receipts a ON a.invitation_id=i.id AND a.revision=i.revision
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=a.notice_version AND n.digest=a.notice_digest AND n.active
 WHERE i.target_email=mail AND i.issuer_capacity='club_admin' AND a.bound_user IS NULL AND a.expires_at>now()
 AND sdl_rbac_v5.staff_invite_valid(i.id)
 AND NOT EXISTS(SELECT FROM auth.users u WHERE lower(u.email)=mail AND u.deleted_at IS NULL)))
 THEN RETURN '{}'::jsonb; END IF;
 RETURN jsonb_build_object('error',jsonb_build_object('http_code',403,'message','Registration requires a valid invitation and current legal acceptance.'));
END; $function$;


CREATE FUNCTION sdl_rbac_v5.staff_recipient(p_token text)
RETURNS sdl_rbac_v5.staff_invitations LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i sdl_rbac_v5.staff_invitations; uid uuid:=auth.uid(); mail text;
BEGIN
 IF NOT sdl_rbac_v5.session_exists() OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO mail FROM auth.users WHERE id=uid AND email_confirmed_at IS NOT NULL
 AND NOT is_anonymous AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) FOR SHARE;
 PERFORM FROM auth.sessions WHERE user_id=uid AND id=(auth.jwt()->>'session_id')::uuid AND (not_after IS NULL OR not_after>now()) FOR SHARE;
 IF NOT FOUND OR mail IS NULL THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM sdl_rbac_v5.staff_invitations WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND OR i.target_email<>mail OR i.issued_by=uid OR
    (i.issuer_capacity='manager' AND NOT EXISTS(SELECT FROM public.profiles WHERE id=uid AND created_at<=i.created_at AND status='active'))
 THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 IF i.redeemed_at IS NOT NULL THEN RAISE EXCEPTION 'Already accepted' USING ERRCODE='PT409'; END IF;
 PERFORM FROM public.organizations WHERE id=i.organization_id FOR UPDATE;
 PERFORM FROM public.teams t JOIN sdl_rbac_v5.staff_invitation_assignments a ON a.team_id=t.id WHERE a.invitation_id=i.id ORDER BY t.id FOR SHARE OF t;
 PERFORM FROM public.profiles WHERE id IN(uid,i.issued_by) ORDER BY id FOR UPDATE;
 PERFORM FROM public.organization_memberships WHERE user_id IN(uid,i.issued_by) AND organization_id=i.organization_id ORDER BY user_id,role FOR SHARE;
 PERFORM FROM public.team_memberships m JOIN sdl_rbac_v5.staff_invitation_assignments a ON a.team_id=m.team_id
  WHERE a.invitation_id=i.id AND m.user_id IN(uid,i.issued_by) ORDER BY m.team_id,m.user_id,m.role FOR SHARE OF m;
 IF EXISTS(SELECT FROM public.profiles WHERE id=uid AND status<>'active') OR NOT sdl_rbac_v5.staff_invite_valid(i.id)
 THEN RAISE EXCEPTION 'Invitation no longer valid' USING ERRCODE='PT410'; END IF;
 RETURN i;
END $$;

CREATE FUNCTION public.sdl_v5_staff_invite_preview(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.staff_invitations;
BEGIN
 i:=sdl_rbac_v5.staff_recipient(p_token);
 RETURN jsonb_build_object('schema_version',1,'id',i.id,'revision',i.revision,'expires_at',i.expires_at,
 'organization_id',i.organization_id,'name',(SELECT name FROM public.organizations WHERE id=i.organization_id),
 'assignments',sdl_rbac_v5.staff_assignments(i.id));
END $$;

CREATE FUNCTION public.sdl_v5_staff_invite_accept(p_token text,p_revision integer,p_acceptance text,p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.staff_invitations; uid uuid:=auth.uid(); a record; receipt sdl_rbac_v5.staff_registration_receipts;
BEGIN
 i:=sdl_rbac_v5.staff_recipient(p_token);
 IF i.revision IS DISTINCT FROM p_revision THEN RAISE EXCEPTION 'Refresh invitation' USING ERRCODE='PT409'; END IF;
 IF p_acceptance IS NOT NULL THEN
   SELECT r.* INTO receipt FROM sdl_rbac_v5.staff_registration_receipts r
   JOIN sdl_rbac_v5.onboarding_notices n ON n.version=r.notice_version AND n.digest=r.notice_digest AND n.active
   WHERE r.invitation_id=i.id AND r.revision=i.revision AND r.bound_user IS NULL AND r.expires_at>now()
   AND r.secret_hash=encode(extensions.digest(p_acceptance,'sha256'),'hex') FOR UPDATE OF r FOR SHARE OF n;
   IF NOT FOUND THEN RAISE EXCEPTION 'Refresh acceptance' USING ERRCODE='PT409'; END IF;
 ELSIF NOT EXISTS(SELECT FROM sdl_rbac_v5.account_legal_receipts r JOIN sdl_rbac_v5.onboarding_notices n
   ON n.version=r.notice_version AND n.digest=r.notice_digest AND n.active WHERE r.user_id=uid FOR SHARE)
 THEN RAISE EXCEPTION 'Current acceptance required' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM public.profiles WHERE id=uid) THEN
  IF receipt.secret_hash IS NULL OR i.issuer_capacity<>'club_admin' OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 OR p_name !~ '[^[:space:]]'
  THEN RAISE EXCEPTION 'Profile and registration required' USING ERRCODE='22023'; END IF;
  INSERT INTO public.profiles(id,display_name,status) VALUES(uid,btrim(p_name),'active') ON CONFLICT(id) DO NOTHING;
 END IF;
 PERFORM FROM public.profiles WHERE id=uid AND status='active' FOR UPDATE;
 IF NOT FOUND OR NOT sdl_rbac_v5.session_exists() THEN RAISE EXCEPTION 'Inactive profile' USING ERRCODE='42501'; END IF;
 IF receipt.secret_hash IS NOT NULL THEN
   INSERT INTO sdl_rbac_v5.account_legal_receipts(user_id,notice_version,notice_digest,accepted_at)
    VALUES(uid,receipt.notice_version,receipt.notice_digest,receipt.accepted_at) ON CONFLICT(user_id,notice_version) DO NOTHING;
   UPDATE sdl_rbac_v5.staff_registration_receipts SET bound_user=uid WHERE secret_hash=receipt.secret_hash;
 END IF;
 FOR a IN SELECT * FROM sdl_rbac_v5.staff_invitation_assignments WHERE invitation_id=i.id ORDER BY team_id,role LOOP
   PERFORM sdl_rbac_v5.grant_team_staff(i.issued_by,i.organization_id,a.team_id,uid,a.role,i.reason);
   INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,team_id,target_id,reason)
   VALUES(i.issued_by,a.role||'_assigned',i.organization_id,a.team_id,uid,i.reason);
 END LOOP;
 UPDATE sdl_rbac_v5.staff_invitations SET redeemed_at=now(),redeemed_by=uid WHERE id=i.id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason)
 VALUES(uid,'staff_invite_accepted',i.organization_id,i.id,'Recipient confirmed staff invitation');
 RETURN jsonb_build_object('schema_version',1,'status','accepted','id',i.id,'organization_id',i.organization_id,
  'assignments',sdl_rbac_v5.staff_assignments(i.id),'refresh_account',true);
END $$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.grant_team_staff(uuid,uuid,uuid,uuid,text,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION sdl_rbac_v5.staff_invite_valid(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION sdl_rbac_v5.staff_assignments(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_issue(uuid,text,jsonb,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_issue(uuid,text,jsonb,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_list(uuid,uuid,integer,uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_list(uuid,uuid,integer,uuid) TO authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.change_staff_invite(uuid,integer,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_rotate(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_rotate(uuid,integer,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_revoke(uuid,integer,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_revoke(uuid,integer,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_auth_staff_registration_accept(text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_auth_staff_registration_accept(text,text,text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.staff_recipient(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_preview(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_preview(text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_v5_staff_invite_accept(text,integer,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_v5_staff_invite_accept(text,integer,text,text) TO authenticated;
