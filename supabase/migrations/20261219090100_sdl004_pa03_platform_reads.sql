-- PA-03. Private helpers, fixed JSON shapes and opaque keyset cursors.
DO $$
BEGIN
 IF (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.sdl_v5_audit_history(text,uuid,bigint,integer)'::regprocedure)
  IS DISTINCT FROM '81e51e3c3a63054339170fda3e2355e1'
 OR (SELECT md5(prosrc) FROM pg_proc WHERE oid='public.sdl_v5_account_context()'::regprocedure)
  IS DISTINCT FROM '5dbc670ff2a958cdd51c0fab593e0fee'
 THEN RAISE EXCEPTION 'Reconcile PA read dependencies'; END IF;
END $$;

CREATE FUNCTION sdl_rbac_v5.pa_read(p_action text,p_limit int,p_query text DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NOT sdl_rbac_v5.platform_allowed('view') OR sdl_rbac_v5.csv_requested() THEN
  RAISE EXCEPTION 'Platform view required' USING ERRCODE='42501'; END IF;
 IF p_limit IS NULL OR p_limit NOT BETWEEN 1 AND 50 OR length(p_query)>254 THEN
  RAISE EXCEPTION 'Invalid page or query' USING ERRCODE='22023'; END IF;
 IF p_action IS NOT NULL THEN
  INSERT INTO sdl_rbac_v5.events(actor,action,reason) VALUES(auth.uid(),p_action,'Platform workspace read');
 END IF;
END $$;

CREATE FUNCTION sdl_rbac_v5.pa_page(rows_json jsonb,n int)
RETURNS jsonb LANGUAGE sql IMMUTABLE SET search_path='' AS $$
 SELECT jsonb_build_object('schema_version',1,'items',coalesce(rows_json-n,'[]'::jsonb),
  'next_cursor',CASE WHEN jsonb_array_length(rows_json)>n THEN rows_json->(n-1)->>'id' END);
$$;

-- Only active profiles backed by usable, verified Auth identities count as active.
CREATE VIEW sdl_rbac_v5.pa_accounts AS
 SELECT p.id,p.display_name,p.status AS profile_status,lower(u.email) AS email,
  coalesce(p.status='active' AND u.email_confirmed_at IS NOT NULL AND (u.banned_until IS NULL OR u.banned_until<=now()),false) AS active
 FROM public.profiles p JOIN auth.users u ON u.id=p.id
 WHERE u.deleted_at IS NULL AND NOT u.is_anonymous;
REVOKE ALL ON sdl_rbac_v5.pa_accounts FROM PUBLIC,anon,authenticated,service_role;

CREATE FUNCTION sdl_rbac_v5.pa_club_summary(p_org uuid)
RETURNS jsonb LANGUAGE sql STABLE SET search_path='' AS $$
 SELECT jsonb_build_object('id',o.id,'name',o.name,'slug',o.slug,'status',o.status,
  'active_teams',(SELECT count(*) FROM public.teams t WHERE t.organization_id=o.id AND t.status='active' AND o.status='active'),
  'players',(SELECT count(*) FROM public.players p WHERE p.organization_id=o.id),
  'staff',counts.staff,'administrators',counts.admins,
  'onboarding',CASE WHEN o.status<>'active' THEN 'inactive' WHEN counts.admins>0 THEN 'appointed'
   WHEN EXISTS(SELECT FROM public.organization_memberships m WHERE m.organization_id=o.id AND m.role='admin' AND m.status='active') THEN 'review'
   WHEN EXISTS(SELECT FROM sdl_rbac_v5.pa_invites i WHERE i.organization_id=o.id AND sdl_rbac_v5.pa_valid(i.id)) THEN 'pending'
   ELSE 'needs_admin' END)
 FROM public.organizations o CROSS JOIN LATERAL (
  SELECT count(DISTINCT m.user_id) AS staff,count(*) FILTER(WHERE m.role='admin') AS admins
  FROM public.organization_memberships m JOIN sdl_rbac_v5.pa_accounts a ON a.id=m.user_id AND a.active
  WHERE m.organization_id=o.id AND m.status='active' AND o.status='active'
 ) counts WHERE o.id=p_org;
$$;

CREATE FUNCTION public.sdl_pa_overview()
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_overview',1);
 RETURN jsonb_build_object('schema_version',1,'scope','platform','as_of',now(),
  'active_clubs',(SELECT count(*) FROM public.organizations WHERE status='active'),
  'active_teams',(SELECT count(*) FROM public.teams t JOIN public.organizations o ON o.id=t.organization_id WHERE t.status='active' AND o.status='active'),
  'players',(SELECT count(*) FROM public.players),
  'accounts',(SELECT count(*) FROM sdl_rbac_v5.pa_accounts),
  'clubs_without_admin',(SELECT count(*) FROM public.organizations o WHERE o.status='active' AND NOT EXISTS(
    SELECT FROM public.organization_memberships m JOIN sdl_rbac_v5.pa_accounts a ON a.id=m.user_id AND a.active
    WHERE m.organization_id=o.id AND m.role='admin' AND m.status='active')));
END $$;

CREATE FUNCTION public.sdl_pa_clubs(p_query text DEFAULT NULL,p_cursor uuid DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_clubs',p_limit,p_query);
 RETURN sdl_rbac_v5.pa_page((SELECT jsonb_agg(sdl_rbac_v5.pa_club_summary(q.id) ORDER BY q.id) FROM (
  SELECT id FROM public.organizations WHERE status='active' AND (p_cursor IS NULL OR id>p_cursor)
  AND (p_query IS NULL OR strpos(lower(name),lower(btrim(p_query)))>0) ORDER BY id LIMIT p_limit+1
 ) q),p_limit);
END $$;

CREATE FUNCTION public.sdl_pa_club(p_org uuid,p_cursor uuid DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE club jsonb;
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_club',p_limit);
 club:=sdl_rbac_v5.pa_club_summary(p_org);
 IF club IS NULL THEN RAISE EXCEPTION 'Unknown club' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('club',club) || sdl_rbac_v5.pa_page((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (
  SELECT a.id,a.display_name,m.status AS membership_status,
   (a.active AND m.status='active' AND club->>'status'='active') AS active
  FROM public.organization_memberships m JOIN sdl_rbac_v5.pa_accounts a ON a.id=m.user_id
  WHERE m.organization_id=p_org AND m.role='admin' AND (p_cursor IS NULL OR a.id>p_cursor)
  ORDER BY a.id LIMIT p_limit+1
 ) q),p_limit);
END $$;

CREATE FUNCTION public.sdl_pa_accounts(p_query text DEFAULT NULL,p_email text DEFAULT NULL,p_org uuid DEFAULT NULL,
 p_cursor uuid DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_accounts',p_limit,p_query);
 IF p_email IS NOT NULL THEN
   IF NOT sdl_rbac_v5.platform_allowed('sensitive_write') THEN RAISE EXCEPTION 'Step up for exact lookup' USING ERRCODE='42501'; END IF;
   IF p_org IS NULL OR length(p_email)>254 OR btrim(p_email)!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    THEN RAISE EXCEPTION 'Club and exact email required' USING ERRCODE='22023'; END IF;
 END IF;
 IF p_org IS NOT NULL AND NOT EXISTS(SELECT FROM public.organizations WHERE id=p_org AND status='active')
 THEN RAISE EXCEPTION 'Inactive club' USING ERRCODE='22023'; END IF;
 RETURN sdl_rbac_v5.pa_page((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (
  SELECT a.id,a.display_name,a.profile_status,a.active,
    CASE WHEN sdl_rbac_v5.platform_allowed('sensitive_write') THEN sdl_rbac_v5.pa_admin_action(p_org,a.id,auth.uid()) ELSE 'none' END AS admin_action
  FROM sdl_rbac_v5.pa_accounts a WHERE (p_cursor IS NULL OR a.id>p_cursor)
   AND (p_query IS NULL OR strpos(lower(coalesce(a.display_name,'')),lower(btrim(p_query)))>0)
   AND (p_email IS NULL OR a.email=lower(btrim(p_email)))
  ORDER BY a.id LIMIT p_limit+1
 ) q),p_limit);
END $$;

CREATE FUNCTION public.sdl_pa_roles(p_user uuid,p_cursor text DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE usable boolean;
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_roles',p_limit,p_cursor);
 SELECT active INTO usable FROM sdl_rbac_v5.pa_accounts WHERE id=p_user;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown account' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('user_id',p_user) || sdl_rbac_v5.pa_page((WITH assignments AS (
  SELECT 'club:'||m.organization_id||':'||m.role AS id,
   CASE WHEN m.role='admin' THEN 'club_admin' ELSE 'staff' END AS role,
   o.id AS organization_id,o.name AS club,NULL::uuid AS team_id,NULL::text AS team,m.status,
   usable AND o.status='active' AND m.status='active' AS active
  FROM public.organization_memberships m JOIN public.organizations o ON o.id=m.organization_id WHERE m.user_id=p_user
  UNION ALL
  SELECT 'team:'||t.id||':'||m.role,m.role,o.id,o.name,t.id,t.name,m.status,
   usable AND o.status='active' AND t.status='active' AND m.status='active' AND EXISTS(
    SELECT FROM public.organization_memberships om WHERE om.user_id=p_user AND om.organization_id=o.id AND om.status='active')
  FROM public.team_memberships m JOIN public.teams t ON t.id=m.team_id JOIN public.organizations o ON o.id=t.organization_id
  WHERE m.user_id=p_user AND m.role IN ('manager','coach')
  UNION ALL
  SELECT 'guardian','guardian',NULL,NULL,NULL,NULL,'verified',usable
  WHERE EXISTS(SELECT FROM public.athlete_guardians WHERE user_id=p_user AND status='verified')
  UNION ALL
  SELECT 'platform','platform_admin',NULL,NULL,NULL,NULL,
   CASE WHEN revoked_at IS NOT NULL THEN 'revoked' WHEN granted_at>now() THEN 'scheduled' ELSE 'active' END,
   usable AND revoked_at IS NULL AND granted_at<=now() FROM sdl_rbac_v5.platform_admin_grants WHERE user_id=p_user
 ) SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id COLLATE "C") FROM
 (SELECT * FROM assignments WHERE p_cursor IS NULL OR id COLLATE "C">p_cursor ORDER BY id COLLATE "C" LIMIT p_limit+1) q),p_limit);
END $$;

CREATE FUNCTION public.sdl_pa_invites(p_org uuid,p_cursor uuid DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM sdl_rbac_v5.pa_read('pa_invites',p_limit);
 IF NOT EXISTS(SELECT FROM public.organizations WHERE id=p_org) THEN RAISE EXCEPTION 'Unknown club' USING ERRCODE='22023'; END IF;
 RETURN jsonb_build_object('organization_id',p_org) || sdl_rbac_v5.pa_page((SELECT jsonb_agg(to_jsonb(q) ORDER BY q.id) FROM (
  SELECT id,revision,created_at,expires_at,issued_by=auth.uid() AS own_invitation,
   CASE WHEN sdl_rbac_v5.platform_allowed('sensitive_write') THEN target_email END AS email,
   CASE WHEN redeemed_at IS NOT NULL THEN 'accepted' WHEN revoked_at IS NOT NULL THEN 'revoked'
    WHEN expires_at<=now() THEN 'expired' WHEN sdl_rbac_v5.pa_valid(id) THEN 'pending' ELSE 'invalidated' END AS status
  FROM sdl_rbac_v5.pa_invites WHERE organization_id=p_org AND (p_cursor IS NULL OR id>p_cursor)
  ORDER BY id LIMIT p_limit+1
 ) q),p_limit);
END $$;

-- The v5 function records audit_access. Omit player IDs and unrelated targets.
CREATE FUNCTION public.sdl_pa_activity(p_before bigint DEFAULT NULL,p_limit int DEFAULT 25)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE page jsonb;
BEGIN
 PERFORM sdl_rbac_v5.pa_read(NULL,p_limit);
 SELECT jsonb_agg(jsonb_build_object('id',h.id::text,'occurred_at',h.occurred_at,'action',h.action,'actor',h.actor,
  'organization_id',e.organization_id,'target_id',CASE WHEN e.id IS NOT NULL THEN h.target_id END)
  ORDER BY h.id DESC) INTO page FROM public.sdl_v5_audit_history('platform',NULL,p_before,p_limit+1) h
  LEFT JOIN sdl_rbac_v5.events e ON e.id=h.id AND h.action IN ('club_created','club_admin_assigned','club_admin_removed',
   'pa_invite_issued','pa_invite_rotated','pa_invite_revoked','pa_invite_accepted');
 RETURN sdl_rbac_v5.pa_page(page,p_limit);
END $$;

REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_read(text,int,text) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_page(jsonb,int) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION sdl_rbac_v5.pa_club_summary(uuid) FROM PUBLIC,anon,authenticated,service_role;
REVOKE ALL ON FUNCTION public.sdl_pa_overview() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_overview() TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_clubs(text,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_clubs(text,uuid,int) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_club(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_club(uuid,uuid,int) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_accounts(text,text,uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_accounts(text,text,uuid,uuid,int) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_roles(uuid,text,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_roles(uuid,text,int) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_invites(uuid,uuid,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_invites(uuid,uuid,int) TO authenticated;
REVOKE ALL ON FUNCTION public.sdl_pa_activity(bigint,int) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.sdl_pa_activity(bigint,int) TO authenticated;
