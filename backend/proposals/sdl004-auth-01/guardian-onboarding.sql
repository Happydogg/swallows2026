-- SDL-004-AUTH-01 candidate ONLY. Based on sdl-staging 55278f2f and hosted RBAC v5.1.
-- Review and run on disposable clone before migration approval. Do not apply to hosted DB yet.
BEGIN;
SET LOCAL lock_timeout='5s';
-- Deliberately stop if a legacy pending invite needs a migration/reissue decision.
DO $preflight$ BEGIN
 IF EXISTS(SELECT 1 FROM public.sdl_guardian_invitations WHERE redeemed_at IS NULL AND revoked_at IS NULL AND expires_at>now()) THEN
  RAISE EXCEPTION 'Resolve pending legacy invitations before cutover';
 END IF;
END; $preflight$;

CREATE TABLE sdl_rbac_v5.onboarding_groups (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id),
 organization_id uuid NOT NULL REFERENCES public.organizations(id),
 issued_by uuid NOT NULL REFERENCES auth.users(id),
 target_email text NOT NULL CHECK(target_email=lower(btrim(target_email))),
 target_name text NOT NULL CHECK(length(btrim(target_name)) BETWEEN 1 AND 120),
 relationship text NOT NULL CHECK(relationship IN ('parent','guardian')),
 suggested_phone text CHECK(suggested_phone ~ '^\+[1-9][0-9]{7,14}$'),
 token_hash text NOT NULL UNIQUE CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 revision integer NOT NULL DEFAULT 1,
 revoked_at timestamptz, redeemed_at timestamptz, redeemed_by uuid REFERENCES auth.users(id),
 disputed_at timestamptz, dispute_note text,
 preview_id uuid, preview_user uuid, preview_session uuid, preview_until timestamptz,
 last_rotated_at timestamptz
);
CREATE INDEX onboarding_groups_team_created ON sdl_rbac_v5.onboarding_groups(team_id,created_at DESC,id);
CREATE INDEX onboarding_groups_email_pending ON sdl_rbac_v5.onboarding_groups(target_email,expires_at) WHERE redeemed_at IS NULL AND revoked_at IS NULL AND disputed_at IS NULL;
CREATE TABLE sdl_rbac_v5.onboarding_members (
 group_id uuid NOT NULL REFERENCES sdl_rbac_v5.onboarding_groups(id),
 invitation_id uuid NOT NULL UNIQUE REFERENCES public.sdl_guardian_invitations(id),
 PRIMARY KEY(group_id,invitation_id)
);
-- Only a separately approved, versioned privacy/guardian notice may be activated.
-- No synthetic or default consent text is seeded in this candidate.
CREATE TABLE sdl_rbac_v5.onboarding_notices (
 version text PRIMARY KEY CHECK(length(version) BETWEEN 1 AND 100),
 notice_text text NOT NULL CHECK(length(btrim(notice_text)) BETWEEN 1 AND 50000),
 digest text NOT NULL CHECK(digest ~ '^[0-9a-f]{64}$'),
 active boolean NOT NULL DEFAULT false,
 CHECK(digest=encode(extensions.digest(convert_to(notice_text,'UTF8'),'sha256'),'hex'))
);
CREATE UNIQUE INDEX onboarding_one_active_notice ON sdl_rbac_v5.onboarding_notices((active)) WHERE active;
CREATE TABLE sdl_rbac_v5.onboarding_receipts (
 group_id uuid PRIMARY KEY REFERENCES sdl_rbac_v5.onboarding_groups(id),
 user_id uuid NOT NULL REFERENCES auth.users(id),
 notice_version text NOT NULL REFERENCES sdl_rbac_v5.onboarding_notices(version),
 notice_digest text NOT NULL,
 confirmed_player_ids uuid[] NOT NULL,
 accepted_at timestamptz NOT NULL DEFAULT now(),
 privacy_acknowledged boolean NOT NULL CHECK(privacy_acknowledged),
 guardian_confirmed boolean NOT NULL CHECK(guardian_confirmed)
);
CREATE TABLE sdl_rbac_v5.onboarding_account_details (
 user_id uuid PRIMARY KEY REFERENCES auth.users(id),
 full_name text NOT NULL CHECK(length(btrim(full_name)) BETWEEN 1 AND 120),
 preferred_language text NOT NULL CHECK(preferred_language IN ('en','zh-Hant','zh-Hans','ja')),
 mobile text CHECK(mobile ~ '^\+[1-9][0-9]{7,14}$'),
 mobile_verified boolean NOT NULL DEFAULT false CHECK(NOT mobile_verified),
 updated_at timestamptz NOT NULL DEFAULT now()
);
DO $acl$ DECLARE tbl text; BEGIN
 FOREACH tbl IN ARRAY ARRAY['onboarding_groups','onboarding_members','onboarding_notices','onboarding_receipts','onboarding_account_details'] LOOP
  EXECUTE format('ALTER TABLE sdl_rbac_v5.%I ENABLE ROW LEVEL SECURITY',tbl);
  EXECUTE format('REVOKE ALL ON TABLE sdl_rbac_v5.%I FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin',tbl);
 END LOOP;
END; $acl$;

CREATE FUNCTION sdl_rbac_v5.onboarding_staff(p_team uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(SELECT 1 FROM public.teams t JOIN public.organizations o ON o.id=t.organization_id
 WHERE t.id=p_team AND t.status='active' AND o.status='active'
 AND (sdl_rbac_v5.is_club_admin(o.id) OR sdl_rbac_v5.has_team_staff_role(t.id,'manager')));
$$;
-- Original issuer must still be authorized; every selected child must still be
-- in the exact selected team and same enrollment generation. No historical write right.
CREATE FUNCTION sdl_rbac_v5.onboarding_group_valid(p_group uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT EXISTS(
 SELECT 1 FROM sdl_rbac_v5.onboarding_groups g
 JOIN public.teams t ON t.id=g.team_id AND t.organization_id=g.organization_id AND t.status='active'
 JOIN public.organizations o ON o.id=g.organization_id AND o.status='active'
 JOIN public.profiles pr ON pr.id=g.issued_by AND pr.status='active'
 JOIN auth.users issuer ON issuer.id=g.issued_by AND issuer.deleted_at IS NULL AND (issuer.banned_until IS NULL OR issuer.banned_until<=now())
 WHERE g.id=p_group AND g.revoked_at IS NULL AND g.redeemed_at IS NULL AND g.disputed_at IS NULL AND g.expires_at>now()
 AND EXISTS(SELECT 1 FROM public.organization_memberships om WHERE om.organization_id=g.organization_id
  AND om.user_id=g.issued_by AND om.status='active' AND
  (om.role='admin' OR (om.role='staff' AND EXISTS(SELECT 1 FROM public.team_memberships tm WHERE tm.team_id=g.team_id AND tm.user_id=g.issued_by AND tm.role='manager' AND tm.status='active'))))
 AND EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_members m WHERE m.group_id=g.id)
 AND NOT EXISTS(
 SELECT 1 FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id
 WHERE m.group_id=g.id AND (
  NOT i.v5_scoped OR i.organization_id<>g.organization_id OR i.issued_by<>g.issued_by OR i.target_email<>g.target_email
  OR i.issued_team IS DISTINCT FROM g.team_id OR i.revoked_at IS NOT NULL OR i.redeemed_at IS NOT NULL OR i.expires_at<=now()
  OR NOT EXISTS(SELECT 1 FROM public.players p JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=p.organization_id
   JOIN public.sdl_club_enrollments e ON e.id=i.enrollment_id AND e.generation=i.enrollment_generation AND e.athlete_id=p.athlete_id AND e.organization_id=p.organization_id
   WHERE p.id=i.player_id AND p.athlete_id=i.athlete_id AND p.organization_id=g.organization_id AND pm.team_id=g.team_id
   AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL AND e.status='active' AND e.ended_at IS NULL AND e.started_at<=now())
 )));
$$;
-- Lock the group and current authorization inputs; recheck under the lock.
-- Used by recipient-facing operations only. No raw token stored.
CREATE FUNCTION sdl_rbac_v5.onboarding_recipient(p_token text) RETURNS sdl_rbac_v5.onboarding_groups
LANGUAGE plpgsql SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; uid uuid:=auth.uid(); mail text;
BEGIN
 IF NOT sdl_rbac_v5.session_exists() OR p_token IS NULL OR p_token!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT lower(email) INTO mail FROM auth.users WHERE id=uid AND email_confirmed_at IS NOT NULL
 AND NOT is_anonymous AND deleted_at IS NULL AND (banned_until IS NULL OR banned_until<=now()) FOR SHARE;
 PERFORM 1 FROM auth.sessions WHERE user_id=uid AND id=(auth.jwt()->>'session_id')::uuid AND (not_after IS NULL OR not_after>now()) FOR SHARE;
 IF mail IS NULL OR EXISTS(SELECT 1 FROM public.profiles WHERE id=uid AND status<>'active') THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO g FROM sdl_rbac_v5.onboarding_groups WHERE token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex') FOR UPDATE;
 IF g.id IS NULL OR g.target_email<>mail OR g.issued_by=uid THEN RAISE EXCEPTION 'Invitation unavailable' USING ERRCODE='42501'; END IF;
 IF g.redeemed_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation already used' USING ERRCODE='PT409'; END IF;
 PERFORM 1 FROM public.organizations WHERE id=g.organization_id FOR SHARE;
 PERFORM 1 FROM public.teams WHERE id=g.team_id FOR SHARE;
 PERFORM 1 FROM public.profiles WHERE id IN (g.issued_by,uid) ORDER BY id FOR SHARE;
 PERFORM 1 FROM public.organization_memberships WHERE organization_id=g.organization_id AND user_id=g.issued_by ORDER BY role FOR SHARE;
 PERFORM 1 FROM public.team_memberships WHERE team_id=g.team_id AND user_id IN(g.issued_by,uid) ORDER BY user_id,role FOR SHARE;
 PERFORM 1 FROM public.sdl_guardian_invitations i JOIN sdl_rbac_v5.onboarding_members m ON m.invitation_id=i.id WHERE m.group_id=g.id ORDER BY i.id FOR UPDATE OF i;
 PERFORM 1 FROM public.players p JOIN public.sdl_guardian_invitations i ON i.player_id=p.id JOIN sdl_rbac_v5.onboarding_members m ON m.invitation_id=i.id WHERE m.group_id=g.id ORDER BY p.id FOR SHARE OF p;
 PERFORM 1 FROM public.player_team_memberships pm JOIN public.sdl_guardian_invitations i ON i.player_id=pm.player_id JOIN sdl_rbac_v5.onboarding_members m ON m.invitation_id=i.id WHERE m.group_id=g.id AND pm.team_id=g.team_id ORDER BY pm.player_id FOR SHARE OF pm;
 PERFORM 1 FROM public.sdl_club_enrollments e JOIN public.sdl_guardian_invitations i ON i.enrollment_id=e.id JOIN sdl_rbac_v5.onboarding_members m ON m.invitation_id=i.id WHERE m.group_id=g.id ORDER BY e.id FOR SHARE OF e;
 IF NOT sdl_rbac_v5.session_exists() OR NOT sdl_rbac_v5.onboarding_group_valid(g.id) OR NOT sdl_rbac_v5.guardian_team_allowed(uid,g.organization_id,g.team_id)
 OR EXISTS(SELECT 1 FROM public.profiles WHERE id=uid AND status<>'active') THEN RAISE EXCEPTION 'Invitation expired, revoked or requires reissue' USING ERRCODE='PT410'; END IF;
 RETURN g;
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_issue(p_team uuid,p_players uuid[],p_email text,p_name text,p_relationship text,p_mobile text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; tok text; pid uuid; issued jsonb; org uuid;
BEGIN
 IF NOT sdl_rbac_v5.onboarding_staff(p_team) THEN RAISE EXCEPTION 'Team access denied' USING ERRCODE='42501'; END IF;
 IF p_players IS NULL OR cardinality(p_players) NOT BETWEEN 1 AND 10 OR array_ndims(p_players)<>1
 OR array_position(p_players,NULL) IS NOT NULL OR (SELECT count(DISTINCT x) FROM unnest(p_players) x)<>cardinality(p_players)
 OR p_email IS NULL OR length(btrim(p_email))>254 OR btrim(p_email)!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
 OR p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 OR p_relationship IS NULL OR p_relationship NOT IN('parent','guardian')
 OR (p_mobile IS NOT NULL AND p_mobile!~'^\+[1-9][0-9]{7,14}$') THEN RAISE EXCEPTION 'Invalid invitation fields' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended('sdl-auth-issue:'||auth.uid()::text,0));
 IF (SELECT count(*) FROM sdl_rbac_v5.onboarding_groups WHERE issued_by=auth.uid() AND created_at>now()-interval '1 hour')>=20 THEN RAISE EXCEPTION 'Invitation rate limit' USING ERRCODE='PT429'; END IF;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team AND status='active' FOR SHARE;
 IF org IS NULL OR NOT sdl_rbac_v5.onboarding_staff(p_team) THEN RAISE EXCEPTION 'Team access denied' USING ERRCODE='42501'; END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO sdl_rbac_v5.onboarding_groups(team_id,organization_id,issued_by,target_email,target_name,relationship,suggested_phone,token_hash,expires_at)
 VALUES(p_team,org,auth.uid(),lower(btrim(p_email)),btrim(p_name),p_relationship,p_mobile,encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),now()+interval '72 hours') RETURNING * INTO g;
 FOR pid IN SELECT x FROM unnest(p_players) x ORDER BY x LOOP
  IF NOT EXISTS(SELECT 1 FROM public.players p JOIN public.player_team_memberships pm ON pm.player_id=p.id AND pm.organization_id=p.organization_id
   WHERE p.id=pid AND p.organization_id=org AND pm.team_id=p_team AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL)
   OR NOT public.sdl_004_pilot_can_invite(pid) THEN RAISE EXCEPTION 'Player scope denied' USING ERRCODE='42501'; END IF;
  issued:=public.sdl_004_pilot_issue_invitation(pid,p_email,encode(extensions.gen_random_bytes(32),'hex'));
  UPDATE public.sdl_guardian_invitations SET issued_team=p_team,expires_at=g.expires_at WHERE id=(issued->>'id')::uuid;
  INSERT INTO sdl_rbac_v5.onboarding_members(group_id,invitation_id) VALUES(g.id,(issued->>'id')::uuid);
 END LOOP;
 IF NOT sdl_rbac_v5.onboarding_group_valid(g.id) THEN RAISE EXCEPTION 'Invitation scope changed' USING ERRCODE='PT409'; END IF;
 RETURN jsonb_build_object('id',g.id,'token',tok,'email',g.target_email,'expires_at',g.expires_at,'revision',g.revision);
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_list(p_team uuid,p_limit integer DEFAULT 50,p_after uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; org uuid;
BEGIN
 IF NOT sdl_rbac_v5.onboarding_staff(p_team) THEN RAISE EXCEPTION 'Team access denied' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 100 THEN RAISE EXCEPTION 'Invalid limit' USING ERRCODE='22023'; END IF;
 SELECT coalesce((SELECT jsonb_agg(jsonb_build_object('id',g.id,'name',g.target_name,'email',g.target_email,'relationship',g.relationship,
 'created_at',g.created_at,'expires_at',g.expires_at,'revision',g.revision,'dispute_reason',g.dispute_note,'status',CASE WHEN g.redeemed_at IS NOT NULL THEN 'redeemed' WHEN g.revoked_at IS NOT NULL THEN 'revoked' WHEN g.disputed_at IS NOT NULL THEN 'needs_review' WHEN g.expires_at<=now() THEN 'expired' WHEN NOT sdl_rbac_v5.onboarding_group_valid(g.id) THEN 'requires_reissue' ELSE 'pending' END,
 'players',(SELECT jsonb_agg(jsonb_build_object('id',i.player_id,'name',p.preferred_name,'jersey',p.jersey,'association_status',CASE WHEN g.redeemed_by IS NOT NULL THEN ag.status ELSE NULL END) ORDER BY p.id)
 FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id JOIN public.players p ON p.id=i.player_id
 LEFT JOIN public.athlete_guardians ag ON ag.athlete_id=i.athlete_id AND ag.user_id=g.redeemed_by WHERE m.group_id=g.id AND p.organization_id=g.organization_id
 AND EXISTS(SELECT 1 FROM public.player_team_memberships pm WHERE pm.player_id=p.id AND pm.team_id=g.team_id AND pm.organization_id=g.organization_id AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE))) ORDER BY g.id)
 FROM (SELECT * FROM sdl_rbac_v5.onboarding_groups candidate WHERE candidate.team_id=p_team AND (p_after IS NULL OR candidate.id>p_after)
 AND NOT EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=candidate.id AND (NOT public.sdl_004_pilot_can_invite(i.player_id) OR NOT EXISTS(SELECT 1 FROM public.player_team_memberships pm WHERE pm.player_id=i.player_id AND pm.team_id=p_team AND pm.organization_id=candidate.organization_id AND pm.status='active' AND pm.start_date<=CURRENT_DATE AND pm.end_date IS NULL)))
 ORDER BY candidate.id LIMIT p_limit) g),'[]'::jsonb) INTO result;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team;
 PERFORM public.sdl_004_pilot_audit(NULL,org,'onboarding_invitation_list_read',NULL,jsonb_build_object('count',jsonb_array_length(result)));
 RETURN result;
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_rotate(p_id uuid,p_revision integer)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; tok text;
BEGIN
 SELECT * INTO g FROM sdl_rbac_v5.onboarding_groups WHERE id=p_id FOR UPDATE;
 IF g.id IS NULL OR NOT sdl_rbac_v5.onboarding_staff(g.team_id) OR g.issued_by<>auth.uid() THEN RAISE EXCEPTION 'Invitation access denied' USING ERRCODE='42501'; END IF;
 IF p_revision IS DISTINCT FROM g.revision OR NOT sdl_rbac_v5.onboarding_group_valid(g.id) THEN RAISE EXCEPTION 'Refresh or issue a replacement invitation' USING ERRCODE='PT409'; END IF;
 -- Expired/disputed invitations require explicit replacement. Avoid unbounded resends.
 IF g.preview_until IS NOT NULL AND g.preview_until>now() THEN RAISE EXCEPTION 'Recipient is confirming invitation' USING ERRCODE='PT409'; END IF;
 IF g.last_rotated_at IS NOT NULL AND g.last_rotated_at>now()-interval '1 minute' THEN RAISE EXCEPTION 'Wait before requesting another link' USING ERRCODE='PT429'; END IF;
 IF g.revision>=5 THEN RAISE EXCEPTION 'Invitation resend limit' USING ERRCODE='PT429'; END IF;
 tok:=encode(extensions.gen_random_bytes(32),'hex');
 UPDATE sdl_rbac_v5.onboarding_groups SET token_hash=encode(extensions.digest(convert_to(tok,'UTF8'),'sha256'),'hex'),revision=revision+1,last_rotated_at=now(),
 preview_id=NULL,preview_user=NULL,preview_session=NULL,preview_until=NULL WHERE id=g.id RETURNING * INTO g;
 PERFORM public.sdl_004_pilot_audit(NULL,g.organization_id,'onboarding_rotated',g.id,jsonb_build_object('revision',g.revision));
 RETURN jsonb_build_object('id',g.id,'token',tok,'email',g.target_email,'expires_at',g.expires_at,'revision',g.revision);
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_revoke(p_id uuid,p_revision integer)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups;
BEGIN
 SELECT * INTO g FROM sdl_rbac_v5.onboarding_groups WHERE id=p_id FOR UPDATE;
 IF g.id IS NULL OR NOT sdl_rbac_v5.onboarding_staff(g.team_id) THEN RAISE EXCEPTION 'Invitation access denied' USING ERRCODE='42501'; END IF;
 IF p_revision IS DISTINCT FROM g.revision OR g.redeemed_at IS NOT NULL THEN RAISE EXCEPTION 'Invitation changed' USING ERRCODE='PT409'; END IF;
 UPDATE sdl_rbac_v5.onboarding_groups SET revoked_at=coalesce(revoked_at,now()),revision=revision+1,preview_id=NULL,preview_user=NULL,preview_session=NULL,preview_until=NULL WHERE id=g.id;
 UPDATE public.sdl_guardian_invitations i SET revoked_at=coalesce(i.revoked_at,now()) FROM sdl_rbac_v5.onboarding_members m WHERE m.group_id=g.id AND m.invitation_id=i.id AND i.redeemed_at IS NULL;
 PERFORM public.sdl_004_pilot_audit(NULL,g.organization_id,'onboarding_revoked',g.id,'{}');
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_preview(p_token text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; n sdl_rbac_v5.onboarding_notices; nonce uuid:=gen_random_uuid();
BEGIN
 g:=sdl_rbac_v5.onboarding_recipient(p_token);
 SELECT * INTO n FROM sdl_rbac_v5.onboarding_notices WHERE active;
 IF n.version IS NULL THEN RAISE EXCEPTION 'Onboarding notice not approved' USING ERRCODE='PT503'; END IF;
 UPDATE sdl_rbac_v5.onboarding_groups SET preview_id=nonce,preview_user=auth.uid(),preview_session=(auth.jwt()->>'session_id')::uuid,preview_until=least(now()+interval '15 minutes',expires_at) WHERE id=g.id;
 RETURN jsonb_build_object('id',g.id,'preview_id',nonce,'email',g.target_email,'suggested_name',g.target_name,'suggested_mobile',g.suggested_phone,'mobile_verified',false,
 'notice',jsonb_build_object('version',n.version,'digest',n.digest,'text',n.notice_text),
 'players',(SELECT jsonb_agg(jsonb_build_object('id',p.id,'name',p.preferred_name,'jersey',p.jersey,'team',t.name,'relationship',g.relationship) ORDER BY p.id)
 FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id JOIN public.players p ON p.id=i.player_id JOIN public.teams t ON t.id=g.team_id WHERE m.group_id=g.id));
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_confirm(p_token text,p_preview uuid,p_players uuid[],p_notice_version text,p_notice_digest text,p_privacy boolean,p_guardian boolean,p_name text,p_language text,p_mobile text DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; n sdl_rbac_v5.onboarding_notices; uid uuid:=auth.uid(); expected uuid[]; child record;
BEGIN
 g:=sdl_rbac_v5.onboarding_recipient(p_token);
 IF p_preview IS NULL OR g.preview_id IS DISTINCT FROM p_preview OR g.preview_user IS DISTINCT FROM uid
 OR g.preview_session IS DISTINCT FROM (auth.jwt()->>'session_id')::uuid OR g.preview_until IS NULL OR g.preview_until<=now() THEN RAISE EXCEPTION 'Refresh invitation preview' USING ERRCODE='PT409'; END IF;
 SELECT * INTO n FROM sdl_rbac_v5.onboarding_notices WHERE active FOR SHARE;
 IF n.version IS NULL OR p_notice_version IS DISTINCT FROM n.version OR p_notice_digest IS DISTINCT FROM n.digest OR p_privacy IS DISTINCT FROM true OR p_guardian IS DISTINCT FROM true THEN RAISE EXCEPTION 'Current notice and guardian confirmation required' USING ERRCODE='22023'; END IF;
 SELECT array_agg(i.player_id ORDER BY i.player_id) INTO expected FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=g.id;
 IF p_players IS NULL OR expected IS DISTINCT FROM (SELECT array_agg(x ORDER BY x) FROM unnest(p_players) x) THEN RAISE EXCEPTION 'Confirm all proposed players or report a correction' USING ERRCODE='22023'; END IF;
 IF p_name IS NULL OR length(btrim(p_name)) NOT BETWEEN 1 AND 120 OR p_language IS NULL OR p_language NOT IN ('en','zh-Hant','zh-Hans','ja')
 OR (p_mobile IS NOT NULL AND p_mobile!~'^\+[1-9][0-9]{7,14}$') THEN RAISE EXCEPTION 'Invalid account details' USING ERRCODE='22023'; END IF;
 PERFORM pg_advisory_xact_lock(hashtextextended(uid::text,0));
 -- Existing guardian contacts and consent remain untouched; profile data is separate.
 IF EXISTS(SELECT 1 FROM public.team_memberships WHERE team_id=g.team_id AND user_id=uid AND role='parent' AND status<>'active') THEN RAISE EXCEPTION 'Existing team relationship requires review' USING ERRCODE='42501'; END IF;
 FOR child IN SELECT i.* FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=g.id ORDER BY i.athlete_id LOOP
  PERFORM 1 FROM public.athlete_guardians WHERE athlete_id=child.athlete_id AND user_id=uid FOR UPDATE;
  IF EXISTS(SELECT 1 FROM public.athlete_guardians WHERE athlete_id=child.athlete_id AND user_id=uid AND (status<>'verified' OR relationship<>g.relationship)) THEN RAISE EXCEPTION 'Existing guardian relationship requires review' USING ERRCODE='42501'; END IF;
 END LOOP;
 INSERT INTO public.profiles(id,display_name,status) VALUES(uid,btrim(p_name),'active') ON CONFLICT(id) DO NOTHING;
 PERFORM 1 FROM public.profiles WHERE id=uid AND status='active' FOR SHARE;
 IF NOT FOUND OR NOT sdl_rbac_v5.session_exists() OR NOT sdl_rbac_v5.onboarding_group_valid(g.id) OR NOT sdl_rbac_v5.guardian_team_allowed(uid,g.organization_id,g.team_id) THEN RAISE EXCEPTION 'Invitation access changed' USING ERRCODE='42501'; END IF;
 INSERT INTO sdl_rbac_v5.onboarding_account_details(user_id,full_name,preferred_language,mobile) VALUES(uid,btrim(p_name),p_language,p_mobile)
 ON CONFLICT(user_id) DO UPDATE SET full_name=EXCLUDED.full_name,preferred_language=EXCLUDED.preferred_language,mobile=coalesce(EXCLUDED.mobile,sdl_rbac_v5.onboarding_account_details.mobile),mobile_verified=false,updated_at=now();
 INSERT INTO sdl_rbac_v5.onboarding_receipts(group_id,user_id,notice_version,notice_digest,confirmed_player_ids,privacy_acknowledged,guardian_confirmed)
 VALUES(g.id,uid,n.version,n.digest,expected,true,true);
 INSERT INTO public.athlete_guardians(athlete_id,user_id,status,relationship)
 SELECT DISTINCT i.athlete_id,uid,'verified',g.relationship FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=g.id ON CONFLICT DO NOTHING;
 INSERT INTO public.team_memberships(team_id,user_id,role,status) VALUES(g.team_id,uid,'parent','active') ON CONFLICT DO NOTHING;
 -- Never reactivate suspended/revoked links or memberships via a fresh invite.
 IF EXISTS(SELECT 1 FROM sdl_rbac_v5.onboarding_members m JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=g.id AND NOT EXISTS(SELECT 1 FROM public.athlete_guardians ag WHERE ag.athlete_id=i.athlete_id AND ag.user_id=uid AND ag.status='verified' AND ag.relationship=g.relationship))
 OR NOT EXISTS(SELECT 1 FROM public.team_memberships WHERE team_id=g.team_id AND user_id=uid AND role='parent' AND status='active') THEN RAISE EXCEPTION 'Relationship changed' USING ERRCODE='PT409'; END IF;
 UPDATE public.sdl_guardian_invitations i SET redeemed_at=now(),redeemed_by=uid FROM sdl_rbac_v5.onboarding_members m WHERE m.group_id=g.id AND i.id=m.invitation_id;
 UPDATE sdl_rbac_v5.onboarding_groups SET redeemed_at=now(),redeemed_by=uid,preview_id=NULL,preview_user=NULL,preview_session=NULL,preview_until=NULL WHERE id=g.id;
 PERFORM public.sdl_004_pilot_audit(NULL,g.organization_id,'onboarding_confirmed',g.id,jsonb_build_object('notice_version',n.version,'player_count',cardinality(expected)));
 RETURN jsonb_build_object('linked',true,'id',g.id,'player_ids',expected);
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_report(p_token text,p_preview uuid,p_reason text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups;
BEGIN
 g:=sdl_rbac_v5.onboarding_recipient(p_token);
 IF p_preview IS NULL OR g.preview_id IS DISTINCT FROM p_preview OR g.preview_user IS DISTINCT FROM auth.uid() OR g.preview_session IS DISTINCT FROM (auth.jwt()->>'session_id')::uuid OR g.preview_until IS NULL OR g.preview_until<=now() THEN RAISE EXCEPTION 'Refresh invitation preview' USING ERRCODE='PT409'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Correction reason required' USING ERRCODE='22023'; END IF;
 UPDATE sdl_rbac_v5.onboarding_groups SET disputed_at=now(),dispute_note=btrim(p_reason),revision=revision+1,preview_id=NULL,preview_user=NULL,preview_session=NULL,preview_until=NULL WHERE id=g.id;
 PERFORM public.sdl_004_pilot_audit(NULL,g.organization_id,'onboarding_disputed',g.id,'{}');
END; $$;

-- Never expose private helpers. Old issue/redeem RPCs remain available to the
-- function owner only; old browser/Worker routes must fail closed at cutover.
REVOKE ALL ON FUNCTION sdl_rbac_v5.onboarding_staff(uuid),sdl_rbac_v5.onboarding_group_valid(uuid),sdl_rbac_v5.onboarding_recipient(text) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
REVOKE ALL ON FUNCTION public.sdl_004_pilot_issue_invitation(uuid,text,text),public.sdl_004_pilot_redeem_invitation(text),public.sdl_004_pilot_invitations(uuid),public.sdl_004_pilot_revoke_invitation(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_auth_onboarding_issue(uuid,uuid[],text,text,text,text),public.sdl_auth_onboarding_list(uuid,integer,uuid),public.sdl_auth_onboarding_rotate(uuid,integer),public.sdl_auth_onboarding_revoke(uuid,integer),public.sdl_auth_onboarding_preview(text),public.sdl_auth_onboarding_confirm(text,uuid,uuid[],text,text,boolean,boolean,text,text,text),public.sdl_auth_onboarding_report(text,uuid,text) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.sdl_auth_onboarding_issue(uuid,uuid[],text,text,text,text),public.sdl_auth_onboarding_list(uuid,integer,uuid),public.sdl_auth_onboarding_rotate(uuid,integer),public.sdl_auth_onboarding_revoke(uuid,integer),public.sdl_auth_onboarding_preview(text),public.sdl_auth_onboarding_confirm(text,uuid,uuid[],text,text,boolean,boolean,text,text,text),public.sdl_auth_onboarding_report(text,uuid,text) TO authenticated;
-- Existing current-team roster remains the eligibility authority.
CREATE FUNCTION sdl_rbac_v5.onboarding_staff_player(p_team uuid,p_player uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT sdl_rbac_v5.onboarding_staff(p_team) AND public.sdl_004_pilot_can_invite(p_player) AND EXISTS(
 SELECT 1 FROM public.player_team_memberships pm JOIN public.teams t ON t.id=pm.team_id AND t.organization_id=pm.organization_id
 JOIN public.players p ON p.id=pm.player_id AND p.organization_id=t.organization_id
 WHERE pm.team_id=p_team AND pm.player_id=p_player AND pm.status='active' AND pm.end_date IS NULL AND pm.start_date<=CURRENT_DATE);
$$;
CREATE TABLE sdl_rbac_v5.onboarding_review_requests(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 team_id uuid NOT NULL REFERENCES public.teams(id),player_id uuid NOT NULL REFERENCES public.players(id),
 guardian_id uuid NOT NULL REFERENCES auth.users(id),requested_by uuid NOT NULL REFERENCES auth.users(id),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 1 AND 500),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE sdl_rbac_v5.onboarding_review_requests ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE sdl_rbac_v5.onboarding_review_requests FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
CREATE FUNCTION public.sdl_auth_guardian_status(p_team uuid,p_player uuid)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE result jsonb; org uuid;
BEGIN
 IF NOT sdl_rbac_v5.onboarding_staff_player(p_team,p_player) THEN RAISE EXCEPTION 'Player scope denied' USING ERRCODE='42501'; END IF;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team;
 SELECT coalesce(jsonb_agg(jsonb_build_object('guardian_id',ag.user_id,'name',coalesce(pr.display_name,'Guardian'),'relationship',ag.relationship,'status',ag.status,'team_restricted',NOT sdl_rbac_v5.guardian_team_allowed(ag.user_id,org,p_team)) ORDER BY ag.user_id),'[]') INTO result
 FROM public.players p JOIN public.athlete_guardians ag ON ag.athlete_id=p.athlete_id JOIN public.profiles pr ON pr.id=ag.user_id WHERE p.id=p_player;
 PERFORM public.sdl_004_pilot_audit(p_player,org,'onboarding_guardian_status_read',NULL,jsonb_build_object('count',jsonb_array_length(result)));
 RETURN result;
END; $$;
CREATE FUNCTION public.sdl_auth_request_guardian_review(p_team uuid,p_player uuid,p_guardian uuid,p_reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE rid uuid; org uuid;
BEGIN
 IF NOT sdl_rbac_v5.onboarding_staff_player(p_team,p_player) OR NOT EXISTS(SELECT 1 FROM public.players p JOIN public.athlete_guardians ag ON ag.athlete_id=p.athlete_id WHERE p.id=p_player AND ag.user_id=p_guardian) THEN RAISE EXCEPTION 'Association access denied' USING ERRCODE='42501'; END IF;
 IF p_reason IS NULL OR length(btrim(p_reason)) NOT BETWEEN 1 AND 500 THEN RAISE EXCEPTION 'Review reason required' USING ERRCODE='22023'; END IF;
 SELECT organization_id INTO org FROM public.teams WHERE id=p_team;
 INSERT INTO sdl_rbac_v5.onboarding_review_requests(team_id,player_id,guardian_id,requested_by,reason) VALUES(p_team,p_player,p_guardian,auth.uid(),btrim(p_reason)) RETURNING id INTO rid;
 PERFORM public.sdl_004_pilot_audit(p_player,org,'onboarding_association_review_requested',rid,'{}');
 RETURN jsonb_build_object('id',rid,'status','needs_review');
END; $$;
REVOKE ALL ON FUNCTION sdl_rbac_v5.onboarding_staff_player(uuid,uuid),public.sdl_auth_guardian_status(uuid,uuid),public.sdl_auth_request_guardian_review(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.sdl_auth_guardian_status(uuid,uuid),public.sdl_auth_request_guardian_review(uuid,uuid,uuid,text) TO authenticated;

CREATE FUNCTION sdl_rbac_v5.onboarding_notice_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Preserve versioned onboarding notice'; END IF;
 IF NEW.version IS DISTINCT FROM OLD.version OR NEW.notice_text IS DISTINCT FROM OLD.notice_text OR NEW.digest IS DISTINCT FROM OLD.digest THEN RAISE EXCEPTION 'Create a new onboarding notice version'; END IF;
 RETURN NEW;
END; $$;
CREATE TRIGGER onboarding_notice_immutable BEFORE UPDATE OR DELETE ON sdl_rbac_v5.onboarding_notices FOR EACH ROW EXECUTE FUNCTION sdl_rbac_v5.onboarding_notice_immutable();
REVOKE ALL ON FUNCTION sdl_rbac_v5.onboarding_notice_immutable() FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;

COMMIT;
