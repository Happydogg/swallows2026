-- AUTH-02 additive proposal after 20261217124523. No notice seed or hook activation.
BEGIN;
SET LOCAL lock_timeout='5s';
CREATE TABLE sdl_rbac_v5.registration_acceptances(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 group_id uuid NOT NULL REFERENCES sdl_rbac_v5.onboarding_groups(id),
 revision integer NOT NULL,
 secret_hash text UNIQUE NOT NULL CHECK(secret_hash ~ '^[0-9a-f]{64}$'),
 notice_version text NOT NULL REFERENCES sdl_rbac_v5.onboarding_notices(version),
 notice_digest text NOT NULL CHECK(notice_digest ~ '^[0-9a-f]{64}$'),
 accepted_at timestamptz NOT NULL DEFAULT now(),
 expires_at timestamptz NOT NULL,
 preview_id uuid,
 preview_user uuid,
 preview_session uuid,
 bound_user uuid REFERENCES auth.users(id),
 bound_at timestamptz,
 video_requested boolean,
 video_results jsonb,
 CHECK ((bound_at IS NULL AND bound_user IS NULL AND video_requested IS NULL AND video_results IS NULL) OR
 (bound_at IS NOT NULL AND bound_user IS NOT NULL AND video_requested IS NOT NULL AND video_results IS NOT NULL))
);
CREATE INDEX registration_acceptances_group_idx ON sdl_rbac_v5.registration_acceptances(group_id,accepted_at);
CREATE TABLE sdl_rbac_v5.account_legal_receipts(
 user_id uuid NOT NULL REFERENCES auth.users(id),
 notice_version text NOT NULL REFERENCES sdl_rbac_v5.onboarding_notices(version),
 notice_digest text NOT NULL CHECK(notice_digest ~ '^[0-9a-f]{64}$'),
 accepted_at timestamptz NOT NULL,
 recorded_at timestamptz NOT NULL DEFAULT now(),
 registration_id uuid REFERENCES sdl_rbac_v5.registration_acceptances(id),
 PRIMARY KEY(user_id,notice_version)
);
ALTER TABLE sdl_rbac_v5.registration_acceptances ENABLE ROW LEVEL SECURITY;
ALTER TABLE sdl_rbac_v5.account_legal_receipts ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON sdl_rbac_v5.registration_acceptances,sdl_rbac_v5.account_legal_receipts FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;

-- Public document only: no invitation, player or recipient information.
CREATE FUNCTION public.sdl_auth_legal_notice() RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path='' AS $$
 SELECT jsonb_build_object('version',version,'digest',digest,'text',notice_text)
 FROM sdl_rbac_v5.onboarding_notices WHERE active
$$;
CREATE FUNCTION public.sdl_auth_registration_accept(p_token text,p_version text,p_digest text,p_accept boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; n sdl_rbac_v5.onboarding_notices; secret text; a sdl_rbac_v5.registration_acceptances;
BEGIN
 IF p_accept IS DISTINCT FROM true OR p_token IS NULL OR p_token!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Registration unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO g FROM sdl_rbac_v5.onboarding_groups WHERE token_hash=encode(extensions.digest(convert_to(p_token,'UTF8'),'sha256'),'hex') FOR UPDATE;
 IF g.id IS NULL OR NOT sdl_rbac_v5.onboarding_group_valid(g.id) THEN RAISE EXCEPTION 'Registration unavailable' USING ERRCODE='42501'; END IF;
 SELECT * INTO n FROM sdl_rbac_v5.onboarding_notices WHERE active FOR SHARE;
 IF n.version IS NULL OR n.version IS DISTINCT FROM p_version OR n.digest IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'Refresh legal documents' USING ERRCODE='PT409'; END IF;
 IF (SELECT count(*) FROM sdl_rbac_v5.registration_acceptances WHERE group_id=g.id AND accepted_at>now()-interval '1 hour')>=10 THEN RAISE EXCEPTION 'Try again later' USING ERRCODE='PT429'; END IF;
 secret:=encode(extensions.gen_random_bytes(32),'hex');
 INSERT INTO sdl_rbac_v5.registration_acceptances(group_id,revision,secret_hash,notice_version,notice_digest,expires_at)
 VALUES(g.id,g.revision,encode(extensions.digest(convert_to(secret,'UTF8'),'sha256'),'hex'),n.version,n.digest,least(g.expires_at,now()+interval '30 minutes')) RETURNING * INTO a;
 RETURN jsonb_build_object('acceptance_token',secret,'expires_at',a.expires_at);
END; $$;

-- Auth Hook cannot receive the browser receipt from native Google OAuth. It
-- checks a current accepted invitation for the verified provider email.
-- No app access follows from hook eligibility alone; the receipt bearer is
-- separately required for preview and activation under the verified session.
CREATE OR REPLACE FUNCTION public.sdl_auth_before_user_created(event jsonb)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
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
END; $$;

CREATE FUNCTION sdl_rbac_v5.registration_receipt(p_token text,p_acceptance text)
RETURNS sdl_rbac_v5.registration_acceptances LANGUAGE plpgsql SET search_path='' AS $$
DECLARE g sdl_rbac_v5.onboarding_groups; a sdl_rbac_v5.registration_acceptances;
BEGIN
 g:=sdl_rbac_v5.onboarding_recipient(p_token);
 IF p_acceptance IS NULL OR p_acceptance!~'^[0-9a-f]{64}$' THEN RAISE EXCEPTION 'Registration acceptance required' USING ERRCODE='42501'; END IF;
 SELECT * INTO a FROM sdl_rbac_v5.registration_acceptances WHERE group_id=g.id AND revision=g.revision
 AND secret_hash=encode(extensions.digest(convert_to(p_acceptance,'UTF8'),'sha256'),'hex') FOR UPDATE;
 IF a.id IS NULL OR a.bound_user IS NOT NULL OR a.expires_at<=now() OR NOT EXISTS(
 SELECT 1 FROM sdl_rbac_v5.onboarding_notices n WHERE n.active AND n.version=a.notice_version AND n.digest=a.notice_digest)
 THEN RAISE EXCEPTION 'Refresh registration acceptance' USING ERRCODE='PT409'; END IF;
 RETURN a;
END; $$;

-- Keep existing tested implementations as owner-only internal calls; no
-- alternate browser-callable legacy path. New names avoid PostgREST ambiguity.
REVOKE ALL ON FUNCTION public.sdl_auth_onboarding_preview(text),public.sdl_auth_onboarding_confirm(text,uuid,uuid[],text,text,boolean,boolean,text,text,text)
 FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;

CREATE FUNCTION public.sdl_auth_onboarding_preview_v2(p_token text,p_acceptance text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a sdl_rbac_v5.registration_acceptances; payload jsonb;
BEGIN
 a:=sdl_rbac_v5.registration_receipt(p_token,p_acceptance);
 payload:=public.sdl_auth_onboarding_preview(p_token);
 IF payload->'notice'->>'version' IS DISTINCT FROM a.notice_version OR payload->'notice'->>'digest' IS DISTINCT FROM a.notice_digest THEN RAISE EXCEPTION 'Refresh registration acceptance' USING ERRCODE='PT409'; END IF;
 UPDATE sdl_rbac_v5.registration_acceptances SET preview_id=(payload->>'preview_id')::uuid,preview_user=auth.uid(),preview_session=(auth.jwt()->>'session_id')::uuid WHERE id=a.id;
 RETURN payload||jsonb_build_object('club',(SELECT jsonb_build_object('id',o.id,'name',o.name) FROM sdl_rbac_v5.onboarding_groups g JOIN public.organizations o ON o.id=g.organization_id WHERE g.id=a.group_id));
END; $$;

CREATE FUNCTION public.sdl_auth_onboarding_confirm_v2(p_token text,p_acceptance text,p_preview uuid,p_players uuid[],p_guardian boolean,p_name text,p_language text,p_mobile text,p_video boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE a sdl_rbac_v5.registration_acceptances; payload jsonb; child record; outcomes jsonb:='[]'; result text; uid uuid:=auth.uid();
BEGIN
 IF p_guardian IS DISTINCT FROM true OR p_video IS NULL THEN RAISE EXCEPTION 'Explicit registration choices required' USING ERRCODE='22023'; END IF;
 a:=sdl_rbac_v5.registration_receipt(p_token,p_acceptance);
 IF p_preview IS NULL OR a.preview_id IS DISTINCT FROM p_preview OR a.preview_user IS DISTINCT FROM uid OR a.preview_session IS DISTINCT FROM (auth.jwt()->>'session_id')::uuid THEN RAISE EXCEPTION 'Refresh invitation preview' USING ERRCODE='PT409'; END IF;
 payload:=public.sdl_auth_onboarding_confirm(p_token,p_preview,p_players,a.notice_version,a.notice_digest,true,true,p_name,p_language,p_mobile);
 INSERT INTO sdl_rbac_v5.account_legal_receipts(user_id,notice_version,notice_digest,accepted_at,registration_id)
 VALUES(uid,a.notice_version,a.notice_digest,a.accepted_at,a.id) ON CONFLICT(user_id,notice_version) DO NOTHING;
 -- Enrollment locks and effective v5 view/download RPC preserve existing governance.
 -- Do not bypass the synthetic fixture boundary. Non-fixture choices are recorded
 -- as requested but ineffective, pending an independently approved release.
 -- Declining is not a withdrawal: do not create an objection or alter prior consent.
 FOR child IN SELECT DISTINCT i.enrollment_id,i.enrollment_generation,i.athlete_id,i.organization_id,i.player_id FROM sdl_rbac_v5.onboarding_members m
 JOIN public.sdl_guardian_invitations i ON i.id=m.invitation_id WHERE m.group_id=a.group_id ORDER BY i.enrollment_id,i.player_id LOOP
  result:='not_requested';
  IF p_video THEN
   PERFORM 1 FROM public.sdl_club_enrollments WHERE id=child.enrollment_id FOR UPDATE;
   IF NOT sdl_rbac_v5.staging_media_fixture(child.player_id,child.enrollment_id,child.enrollment_generation) THEN result:='review_in_settings';
   ELSIF sdl_rbac_v5.active_media_share_consent(child.enrollment_id,child.enrollment_generation) IS NOT NULL THEN result:='already_authorized';
   ELSIF sdl_rbac_v5.has_unresolved_objection(child.athlete_id,child.organization_id,'video')
    OR EXISTS(SELECT 1 FROM sdl_rbac_v5.preferences p WHERE p.enrollment_id=child.enrollment_id AND p.generation=child.enrollment_generation AND p.category='video' AND NOT p.accepted)
    OR EXISTS(SELECT 1 FROM public.sdl_club_consents c WHERE c.enrollment_id=child.enrollment_id AND c.enrollment_generation=child.enrollment_generation AND (c.withdrawn_at IS NOT NULL OR c.invalidated_at IS NOT NULL))
    OR NOT sdl_rbac_v5.guardian_participates(uid,child.player_id) THEN result:='review_in_settings';
   ELSE
    PERFORM public.sdl_v5_set_media_consent(child.player_id,child.enrollment_generation,true,'sdl004-clubhouse-view-download-v2');
    result:=CASE WHEN sdl_rbac_v5.active_media_share_consent(child.enrollment_id,child.enrollment_generation) IS NOT NULL THEN 'authorized' ELSE 'review_in_settings' END;
   END IF;
  END IF;
  outcomes:=outcomes||jsonb_build_array(jsonb_build_object('player_id',child.player_id,'status',result));
 END LOOP;
 UPDATE sdl_rbac_v5.registration_acceptances SET bound_user=uid,bound_at=now(),video_requested=p_video,video_results=outcomes WHERE id=a.id;
 RETURN payload||jsonb_build_object('video_results',outcomes);
END; $$;

-- Existing users accept once without account recreation. No new global role
-- gate is installed in this candidate; frontend prompts after sign-in.
CREATE FUNCTION public.sdl_auth_account_legal_status() RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path='' AS $$
DECLARE n sdl_rbac_v5.onboarding_notices;
BEGIN
 IF NOT public.sdl_004_session_active() THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO n FROM sdl_rbac_v5.onboarding_notices WHERE active;
 IF n.version IS NULL THEN RETURN jsonb_build_object('available',false); END IF;
 RETURN jsonb_build_object('available',true,'version',n.version,'digest',n.digest,'accepted',EXISTS(SELECT 1 FROM sdl_rbac_v5.account_legal_receipts r WHERE r.user_id=auth.uid() AND r.notice_version=n.version AND r.notice_digest=n.digest));
END; $$;
CREATE FUNCTION public.sdl_auth_account_legal_accept(p_version text,p_digest text,p_accept boolean) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE n sdl_rbac_v5.onboarding_notices;
BEGIN
 IF NOT public.sdl_004_session_active() OR p_accept IS DISTINCT FROM true THEN RAISE EXCEPTION 'Not authorized' USING ERRCODE='42501'; END IF;
 SELECT * INTO n FROM sdl_rbac_v5.onboarding_notices WHERE active FOR SHARE;
 IF n.version IS NULL OR n.version IS DISTINCT FROM p_version OR n.digest IS DISTINCT FROM p_digest THEN RAISE EXCEPTION 'Refresh legal documents' USING ERRCODE='PT409'; END IF;
 INSERT INTO sdl_rbac_v5.account_legal_receipts(user_id,notice_version,notice_digest,accepted_at) VALUES(auth.uid(),n.version,n.digest,now()) ON CONFLICT(user_id,notice_version) DO NOTHING;
 RETURN public.sdl_auth_account_legal_status();
END; $$;
REVOKE ALL ON FUNCTION public.sdl_auth_legal_notice(),public.sdl_auth_registration_accept(text,text,text,boolean),public.sdl_auth_onboarding_preview_v2(text,text),public.sdl_auth_onboarding_confirm_v2(text,text,uuid,uuid[],boolean,text,text,text,boolean),public.sdl_auth_account_legal_status(),public.sdl_auth_account_legal_accept(text,text,boolean),sdl_rbac_v5.registration_receipt(text,text),public.sdl_auth_before_user_created(jsonb) FROM PUBLIC,anon,authenticated,service_role,supabase_auth_admin;
GRANT EXECUTE ON FUNCTION public.sdl_auth_legal_notice(),public.sdl_auth_registration_accept(text,text,text,boolean) TO anon,authenticated;
GRANT EXECUTE ON FUNCTION public.sdl_auth_onboarding_preview_v2(text,text),public.sdl_auth_onboarding_confirm_v2(text,text,uuid,uuid[],boolean,text,text,text,boolean),public.sdl_auth_account_legal_status(),public.sdl_auth_account_legal_accept(text,text,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.sdl_auth_before_user_created(jsonb) TO supabase_auth_admin;
COMMIT;
