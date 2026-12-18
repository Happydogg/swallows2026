-- PA-02. Run each candidate migration transactionally, only on the reconciled v5 ledger.
DO $$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.sdl_v5_set_staff(uuid,uuid,text,boolean,text)'::regprocedure)
    IS DISTINCT FROM 'b89e291366f364db275bd771e70b4055'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='sdl_rbac_v5.platform_allowed(text)'::regprocedure)
    IS DISTINCT FROM 'a9f4285ee75c1f7a742c7f2a05400f3e'
 THEN RAISE EXCEPTION 'Reconcile PA authorization dependencies'; END IF;
END $$;

CREATE UNIQUE INDEX sdl_pa_active_club_name ON public.organizations
 (lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g')))) WHERE status='active';

CREATE TABLE sdl_rbac_v5.pa_creations (
 actor uuid NOT NULL REFERENCES public.profiles, request_id uuid NOT NULL,
 name text NOT NULL, reason text NOT NULL, organization_id uuid NOT NULL REFERENCES public.organizations,
 PRIMARY KEY(actor,request_id)
);

CREATE TABLE sdl_rbac_v5.pa_invites (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 organization_id uuid NOT NULL REFERENCES public.organizations,
 issued_by uuid NOT NULL REFERENCES public.profiles, grant_time timestamptz NOT NULL,
 target_email text NOT NULL, original_user uuid,
 token_hash text UNIQUE NOT NULL, request_id uuid NOT NULL,
 reason text NOT NULL, revision int NOT NULL DEFAULT 1 CHECK(revision BETWEEN 1 AND 5),
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL DEFAULT now()+interval '72 hours',
 last_rotated_at timestamptz, revoked_at timestamptz, redeemed_at timestamptz, redeemed_by uuid REFERENCES public.profiles,
 UNIQUE(issued_by,request_id), CHECK(redeemed_by IS DISTINCT FROM issued_by),
 CHECK((redeemed_at IS NULL)=(redeemed_by IS NULL) AND (redeemed_at IS NULL OR revoked_at IS NULL))
);
CREATE INDEX pa_invite_org ON sdl_rbac_v5.pa_invites(organization_id,id);
CREATE INDEX pa_invite_rate ON sdl_rbac_v5.pa_invites(issued_by,created_at);
CREATE INDEX pa_invite_email ON sdl_rbac_v5.pa_invites(target_email) WHERE revoked_at IS NULL AND redeemed_at IS NULL;

CREATE TABLE sdl_rbac_v5.pa_receipts (
 invitation_id uuid NOT NULL REFERENCES sdl_rbac_v5.pa_invites,
 revision int NOT NULL, secret_hash text PRIMARY KEY, accepted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL, notice_version text NOT NULL REFERENCES sdl_rbac_v5.onboarding_notices(version),
 notice_digest text NOT NULL, bound_user uuid REFERENCES public.profiles
);
CREATE INDEX pa_receipt_lookup ON sdl_rbac_v5.pa_receipts(invitation_id,revision);
ALTER TABLE sdl_rbac_v5.pa_creations ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.pa_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.pa_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sdl_rbac_v5.pa_creations,sdl_rbac_v5.pa_invites,sdl_rbac_v5.pa_receipts FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION sdl_rbac_v5.pa_write(p_reason text) RETURNS timestamptz
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE stamp timestamptz;
BEGIN
 IF NOT sdl_rbac_v5.platform_allowed('sensitive_write') THEN RAISE EXCEPTION 'Platform step-up required' USING ERRCODE='42501'; END IF;
 SELECT g.granted_at INTO stamp FROM sdl_rbac_v5.platform_admin_grants g
 JOIN public.profiles p ON p.id=g.user_id AND p.status='active'
 JOIN auth.users u ON u.id=p.id AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
 JOIN auth.sessions s ON s.user_id=u.id AND s.id=(auth.jwt()->>'session_id')::uuid AND (s.not_after IS NULL OR s.not_after>now())
 WHERE g.user_id=auth.uid() AND g.granted_at<=now() AND g.revoked_at IS NULL FOR SHARE;
 IF stamp IS NULL THEN RAISE EXCEPTION 'Platform access denied' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR p_reason !~ '[^[:space:]]' OR length(btrim(p_reason))>500 THEN
   RAISE EXCEPTION 'Reason required' USING ERRCODE='22023'; END IF;
 RETURN stamp;
END $$;

CREATE FUNCTION public.sdl_pa_create_club(p_name text,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE uid uuid:=auth.uid(); prior sdl_rbac_v5.pa_creations; club public.organizations; prefix text; created boolean:=false;
BEGIN
 PERFORM sdl_rbac_v5.pa_write(p_reason);
 p_name:=btrim(p_name); p_reason:=btrim(p_reason);
 IF p_request IS NULL OR p_name IS NULL OR length(p_name) NOT BETWEEN 1 AND 120 OR p_name ~ '[[:cntrl:]]'
   OR p_name !~ '[^[:space:]]' THEN RAISE EXCEPTION 'Invalid club' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('pa-create:'||uid||':'||p_request,0));
 SELECT * INTO prior FROM sdl_rbac_v5.pa_creations WHERE actor=uid AND request_id=p_request;
 IF FOUND THEN
   IF (prior.name,prior.reason) IS DISTINCT FROM (p_name,p_reason) THEN RAISE EXCEPTION 'Changed request' USING ERRCODE='PT409'; END IF;
   SELECT * INTO STRICT club FROM public.organizations WHERE id=prior.organization_id;
 ELSE
   prefix:=btrim(left(regexp_replace(lower(p_name),'[^a-z0-9]+','-','g'),47),'-');
   INSERT INTO public.organizations(name,slug,status)
    VALUES(p_name,coalesce(nullif(prefix,''),'club')||'-'||replace(gen_random_uuid()::text,'-',''),'active') RETURNING * INTO club;
   INSERT INTO sdl_rbac_v5.pa_creations VALUES(uid,p_request,p_name,p_reason,club.id);
   INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason) VALUES(uid,'club_created',club.id,club.id,p_reason);
   created:=true;
 END IF;
 RETURN jsonb_build_object('schema_version',1,'created',created,'club',
   jsonb_build_object('id',club.id,'name',club.name,'slug',club.slug,'status',club.status));
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Club or request exists' USING ERRCODE='PT409';
END $$;

-- Selection and acceptance share the existing v5 dormant-staff rule.
CREATE FUNCTION sdl_rbac_v5.pa_admin_action(p_org uuid,p_target uuid,p_actor uuid)
RETURNS text LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT CASE
 WHEN p_org IS NULL OR p_target=p_actor OR NOT EXISTS(SELECT FROM public.organizations WHERE id=p_org AND status='active') THEN 'none'
 WHEN EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND user_id=p_target AND role='admin' AND status='active') THEN 'revoke'
 WHEN EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND user_id=p_target AND role='admin') THEN 'review'
 WHEN NOT EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND user_id=p_target AND status='active')
 AND EXISTS(SELECT FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id
   WHERE t.organization_id=p_org AND m.user_id=p_target AND m.role IN ('manager','coach') AND m.status='active') THEN 'review'
 WHEN EXISTS(SELECT FROM public.profiles p JOIN auth.users u ON u.id=p.id WHERE p.id=p_target AND p.status='active'
   AND u.deleted_at IS NULL AND NOT u.is_anonymous AND u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until<=now())) THEN 'grant'
 ELSE 'none' END;
$$;

CREATE FUNCTION public.sdl_pa_set_admin(p_org uuid,p_target uuid,p_grant boolean,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE op text;
BEGIN
 PERFORM sdl_rbac_v5.pa_write(p_reason);
 IF p_grant IS NULL OR p_target IS NULL OR p_target=auth.uid() THEN RAISE EXCEPTION 'Invalid selection' USING ERRCODE='22023'; END IF;
 PERFORM FROM public.organizations WHERE id=p_org AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Inactive club' USING ERRCODE='42501'; END IF;
 PERFORM FROM auth.users WHERE id=p_target FOR SHARE;
 PERFORM FROM public.profiles WHERE id=p_target FOR UPDATE;
 op:=sdl_rbac_v5.pa_admin_action(p_org,p_target,auth.uid());
 IF op<>(CASE WHEN p_grant THEN 'grant' ELSE 'revoke' END) THEN RAISE EXCEPTION 'Review assignment' USING ERRCODE='PT409'; END IF;
 PERFORM public.sdl_v5_set_staff(p_org,p_target,'club_admin',p_grant,btrim(p_reason));
 RETURN jsonb_build_object('schema_version',1,'organization_id',p_org,'user_id',p_target,'status',CASE WHEN p_grant THEN 'active' ELSE 'revoked' END);
END $$;

-- A platform grant must remain continuously valid. A subsequent direct appointment
-- supersedes a pending first-admin offer even if that appointment is later removed.
CREATE FUNCTION sdl_rbac_v5.pa_valid(p_id uuid) RETURNS boolean LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT FROM sdl_rbac_v5.pa_invites i
 JOIN public.organizations o ON o.id=i.organization_id AND o.status='active'
 JOIN public.profiles p ON p.id=i.issued_by AND p.status='active'
 JOIN auth.users u ON u.id=p.id AND u.deleted_at IS NULL AND NOT u.is_anonymous AND (u.banned_until IS NULL OR u.banned_until<=now())
 JOIN sdl_rbac_v5.platform_admin_grants g ON g.user_id=i.issued_by AND g.granted_at=i.grant_time AND g.revoked_at IS NULL AND g.granted_at<=now()
 WHERE i.id=p_id AND lower(u.email)<>i.target_email AND i.revoked_at IS NULL AND i.redeemed_at IS NULL AND i.expires_at>now()
 AND (i.original_user IS NULL OR EXISTS(SELECT FROM auth.users v WHERE v.id=i.original_user AND lower(v.email)=i.target_email AND v.deleted_at IS NULL))
 AND NOT EXISTS(SELECT FROM public.organization_memberships m WHERE m.organization_id=o.id AND m.role='admin' AND m.status='active')
 AND NOT EXISTS(SELECT FROM sdl_rbac_v5.events e WHERE e.organization_id=o.id AND e.action='club_admin_assigned' AND e.occurred_at>=i.created_at));
$$;

CREATE FUNCTION public.sdl_pa_invite_issue(p_org uuid,p_email text,p_request uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE stamp timestamptz; uid uuid:=auth.uid(); original uuid; tok text; i sdl_rbac_v5.pa_invites;
BEGIN
 stamp:=sdl_rbac_v5.pa_write(p_reason);
 p_email:=lower(btrim(p_email));
 IF p_request IS NULL OR p_email IS NULL OR length(p_email)>254 OR p_email!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    OR p_email ~ '[[:cntrl:]]' THEN RAISE EXCEPTION 'Invalid invitation' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('pa-issue:'||uid,0));
 PERFORM FROM public.organizations WHERE id=p_org AND status='active' FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Club unavailable' USING ERRCODE='42501'; END IF;
 IF EXISTS(SELECT FROM auth.users WHERE id=uid AND lower(email)=p_email)
 THEN RAISE EXCEPTION 'Invalid recipient' USING ERRCODE='42501'; END IF;
 IF (SELECT count(*) FROM sdl_rbac_v5.pa_invites WHERE issued_by=uid AND created_at>now()-interval '1 hour')>=20
 THEN RAISE EXCEPTION 'Issue limit' USING ERRCODE='PT429'; END IF;
 IF EXISTS(SELECT FROM sdl_rbac_v5.pa_invites x WHERE x.organization_id=p_org AND sdl_rbac_v5.pa_valid(x.id))
 OR EXISTS(SELECT FROM public.organization_memberships WHERE organization_id=p_org AND role='admin' AND status='active')
 THEN RAISE EXCEPTION 'Review club onboarding' USING ERRCODE='PT409'; END IF;
 SELECT id INTO original FROM auth.users WHERE lower(email)=p_email AND deleted_at IS NULL ORDER BY id LIMIT 1;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO sdl_rbac_v5.pa_invites(organization_id,issued_by,grant_time,target_email,original_user,request_id,reason,token_hash)
 VALUES(p_org,uid,stamp,p_email,original,p_request,btrim(p_reason),encode(extensions.digest(tok,'sha256'),'hex')) RETURNING * INTO i;
 IF NOT sdl_rbac_v5.pa_valid(i.id) THEN RAISE EXCEPTION 'Check invitation eligibility' USING ERRCODE='PT409'; END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason) VALUES(uid,'pa_invite_issued',p_org,i.id,i.reason);
 RETURN jsonb_build_object('schema_version',1,'id',i.id,'email',p_email,'token',tok,'expires_at',i.expires_at,'revision',1,'status','pending');
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Refresh invitations' USING ERRCODE='PT409';
END $$;

CREATE FUNCTION sdl_rbac_v5.pa_change(p_id uuid,p_revision int,p_reason text,p_rotate boolean)
RETURNS jsonb LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i sdl_rbac_v5.pa_invites; tok text;
BEGIN
 PERFORM sdl_rbac_v5.pa_write(p_reason);
 SELECT * INTO i FROM sdl_rbac_v5.pa_invites WHERE id=p_id FOR UPDATE;
 IF NOT FOUND OR (p_rotate AND i.issued_by<>auth.uid()) THEN RAISE EXCEPTION 'Invitation denied' USING ERRCODE='42501'; END IF;
 IF p_revision IS DISTINCT FROM i.revision OR i.revoked_at IS NOT NULL OR i.redeemed_at IS NOT NULL
 THEN RAISE EXCEPTION 'Refresh invitation' USING ERRCODE='PT409'; END IF;
 IF p_rotate THEN
   PERFORM FROM public.organizations WHERE id=i.organization_id FOR UPDATE;
   IF NOT sdl_rbac_v5.pa_valid(i.id) THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='PT410'; END IF;
   IF i.revision>=5 OR i.last_rotated_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Rotation limit' USING ERRCODE='PT429'; END IF;
   tok:=encode(extensions.gen_random_bytes(32),'hex');
   UPDATE sdl_rbac_v5.pa_invites SET revision=revision+1,last_rotated_at=now(),token_hash=encode(extensions.digest(tok,'sha256'),'hex')
    WHERE id=p_id RETURNING * INTO i;
 ELSE
   UPDATE sdl_rbac_v5.pa_invites SET revoked_at=now() WHERE id=p_id;
 END IF;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason)
 VALUES(auth.uid(),CASE WHEN p_rotate THEN 'pa_invite_rotated' ELSE 'pa_invite_revoked' END,i.organization_id,i.id,btrim(p_reason));
 RETURN jsonb_build_object('schema_version',1,'id',i.id,'revision',i.revision) ||
  CASE WHEN p_rotate THEN jsonb_build_object('email',i.target_email,'token',tok,'expires_at',i.expires_at,'status','pending')
  ELSE '{"status":"revoked"}'::jsonb END;
END $$;
CREATE FUNCTION public.sdl_pa_invite_rotate(p_id uuid,p_revision int,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sdl_rbac_v5.pa_change(p_id,p_revision,p_reason,true);
$$;
CREATE FUNCTION public.sdl_pa_invite_revoke(p_id uuid,p_revision int,p_reason text)
RETURNS jsonb LANGUAGE sql SECURITY DEFINER SET search_path='' AS $$
 SELECT sdl_rbac_v5.pa_change(p_id,p_revision,p_reason,false);
$$;

CREATE FUNCTION public.sdl_auth_pa_registration_accept(p_token text,p_version text,p_digest text,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.pa_invites; secret text; expiry timestamptz;
BEGIN
 IF p_accept IS DISTINCT FROM true OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$'
 THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM sdl_rbac_v5.pa_invites WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND OR NOT sdl_rbac_v5.pa_valid(i.id) THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 IF NOT EXISTS(SELECT FROM sdl_rbac_v5.onboarding_notices WHERE active AND version=p_version AND digest=p_digest FOR SHARE)
 THEN RAISE EXCEPTION 'Refresh notice' USING ERRCODE='PT409'; END IF;
 IF (SELECT count(*) FROM sdl_rbac_v5.pa_receipts WHERE invitation_id=i.id AND accepted_at>now()-interval '1 hour')>=10
 THEN RAISE EXCEPTION 'Try again later' USING ERRCODE='PT429'; END IF;
 secret:=encode(extensions.gen_random_bytes(32),'hex');
 expiry:=least(now()+interval '30 minutes',i.expires_at);
 INSERT INTO sdl_rbac_v5.pa_receipts(invitation_id,revision,secret_hash,expires_at,notice_version,notice_digest)
 VALUES(i.id,i.revision,encode(extensions.digest(secret,'sha256'),'hex'),expiry,p_version,p_digest);
 RETURN jsonb_build_object('schema_version',1,'acceptance_token',secret,'expires_at',expiry);
END $$;

CREATE FUNCTION sdl_rbac_v5.pa_recipient(p_token text) RETURNS sdl_rbac_v5.pa_invites
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE i sdl_rbac_v5.pa_invites; uid uuid:=auth.uid(); mail text;
BEGIN
 IF NOT sdl_rbac_v5.session_exists() OR p_token IS NULL OR p_token !~ '^[0-9a-f]{64}$' THEN
  RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO i FROM sdl_rbac_v5.pa_invites WHERE token_hash=encode(extensions.digest(p_token,'sha256'),'hex') FOR UPDATE;
 IF NOT FOUND OR i.issued_by=uid OR (i.original_user IS NOT NULL AND i.original_user<>uid)
 THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 PERFORM FROM public.organizations WHERE id=i.organization_id FOR UPDATE;
 PERFORM FROM auth.users WHERE id IN(uid,i.issued_by) ORDER BY id FOR SHARE;
 SELECT lower(email) INTO mail FROM auth.users WHERE id=uid AND email_confirmed_at IS NOT NULL
 AND NOT is_anonymous AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now());
 PERFORM FROM auth.sessions WHERE user_id=uid AND id=(auth.jwt()->>'session_id')::uuid AND (not_after IS NULL OR not_after>now()) FOR SHARE;
 IF NOT FOUND OR mail IS DISTINCT FROM i.target_email OR EXISTS(SELECT FROM auth.users WHERE id<>uid AND deleted_at IS NULL AND lower(email)=mail)
 THEN RAISE EXCEPTION 'Unavailable' USING ERRCODE='42501'; END IF;
 IF i.redeemed_at IS NOT NULL THEN RAISE EXCEPTION 'Already accepted' USING ERRCODE='PT409'; END IF;
 PERFORM FROM public.profiles WHERE id IN(uid,i.issued_by) ORDER BY id FOR SHARE;
 PERFORM FROM sdl_rbac_v5.platform_admin_grants WHERE user_id=i.issued_by AND revoked_at IS NULL FOR SHARE;
 IF EXISTS(SELECT FROM public.profiles WHERE id=uid AND status<>'active') OR NOT sdl_rbac_v5.pa_valid(i.id)
 THEN RAISE EXCEPTION 'Invitation no longer valid' USING ERRCODE='PT410'; END IF;
 RETURN i;
END $$;

CREATE FUNCTION public.sdl_pa_invite_preview(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.pa_invites;
BEGIN
 i:=sdl_rbac_v5.pa_recipient(p_token);
 RETURN jsonb_build_object('schema_version',1,'id',i.id,'revision',i.revision,'expires_at',i.expires_at,
 'organization_id',i.organization_id,'name',(SELECT name FROM public.organizations WHERE id=i.organization_id),'role','club_admin');
END $$;

CREATE FUNCTION public.sdl_pa_invite_accept(p_token text,p_revision int,p_acceptance text,p_name text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE i sdl_rbac_v5.pa_invites; uid uuid:=auth.uid(); receipt sdl_rbac_v5.pa_receipts;
BEGIN
 i:=sdl_rbac_v5.pa_recipient(p_token);
 IF p_revision IS DISTINCT FROM i.revision THEN RAISE EXCEPTION 'Refresh invitation' USING ERRCODE='PT409'; END IF;
 SELECT r.* INTO receipt FROM sdl_rbac_v5.pa_receipts r
 JOIN sdl_rbac_v5.onboarding_notices n ON n.version=r.notice_version AND n.digest=r.notice_digest AND n.active
 WHERE r.invitation_id=i.id AND r.revision=i.revision AND r.bound_user IS NULL AND r.expires_at>now()
 AND r.secret_hash=encode(extensions.digest(p_acceptance,'sha256'),'hex') FOR UPDATE OF r FOR SHARE OF n;
 IF NOT FOUND THEN RAISE EXCEPTION 'Refresh acceptance' USING ERRCODE='PT409'; END IF;
 IF NOT EXISTS(SELECT FROM public.profiles WHERE id=uid) THEN
   IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 OR p_name !~ '[^[:space:]]' OR p_name ~ '[[:cntrl:]]'
   THEN RAISE EXCEPTION 'Profile name required' USING ERRCODE='22023'; END IF;
   INSERT INTO public.profiles(id,display_name,status) VALUES(uid,btrim(p_name),'active') ON CONFLICT(id) DO NOTHING;
 END IF;
 PERFORM FROM public.profiles WHERE id=uid AND status='active' FOR UPDATE;
 IF NOT FOUND OR sdl_rbac_v5.pa_admin_action(i.organization_id,uid,i.issued_by)<>'grant'
 THEN RAISE EXCEPTION 'Review assignment' USING ERRCODE='PT409'; END IF;
 INSERT INTO sdl_rbac_v5.account_legal_receipts(user_id,notice_version,notice_digest,accepted_at)
 VALUES(uid,receipt.notice_version,receipt.notice_digest,receipt.accepted_at) ON CONFLICT(user_id,notice_version) DO NOTHING;
 UPDATE sdl_rbac_v5.pa_receipts SET bound_user=uid WHERE secret_hash=receipt.secret_hash;
 INSERT INTO public.organization_memberships(organization_id,user_id,role,status) VALUES(i.organization_id,uid,'admin','active');
 UPDATE sdl_rbac_v5.pa_invites SET redeemed_at=now(),redeemed_by=uid WHERE id=i.id;
 INSERT INTO sdl_rbac_v5.events(actor,action,organization_id,target_id,reason) VALUES
 (i.issued_by,'club_admin_assigned',i.organization_id,uid,i.reason),
 (uid,'pa_invite_accepted',i.organization_id,i.id,'Confirmed Club Admin invitation');
 RETURN jsonb_build_object('schema_version',1,'id',i.id,'organization_id',i.organization_id,'status','accepted','refresh_account',true);
EXCEPTION WHEN unique_violation THEN RAISE EXCEPTION 'Review assignment' USING ERRCODE='PT409';
END $$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_write(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_create_club(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_create_club(text,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_admin_action(uuid,uuid,uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_set_admin(uuid,uuid,boolean,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_set_admin(uuid,uuid,boolean,text) TO authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_valid(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_invite_issue(uuid,text,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invite_issue(uuid,text,uuid,text) TO authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_change(uuid,int,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_invite_rotate(uuid,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invite_rotate(uuid,int,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_invite_revoke(uuid,int,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invite_revoke(uuid,int,text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_auth_pa_registration_accept(text,text,text,boolean) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_auth_pa_registration_accept(text,text,text,boolean) TO anon,authenticated;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_recipient(text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_invite_preview(text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invite_preview(text) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_invite_accept(text,int,text,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invite_accept(text,int,text,text) TO authenticated;
