-- Read-only. Run on wvurolqbjhuckkkjiiiv before approval to apply.
-- All fields must be true. Reconcile any drift rather than replaying earlier bundles.
WITH expected(version,name) AS (VALUES
 ('20261117151156','sdl004_submission_workflows'),
 ('20261117151227','sdl004_final_pilot'),
 ('20261118081242','sdl004_media_session_revocation'),
 ('20261120132046','sdl004_private_staging_avatars'),
 ('20261126235408','sdl004_v5_1_staging_bundle_f92e2afc'),
 ('20261127060913','sdl004_v5_roster_discovery'),
 ('20261127075638','sdl004_v5_performance_revision_integrity'),
 ('20261127085743','sdl004_v5_staff_directory_read_only'),
 ('20261127124709','sdl004_media_clean_start_fictional_staging_hold'),
 ('20261127124823','sdl004_media_fictional_staging_scoped_activation'),
 ('20261127130854','sdl005_native_iphone_staging_media'),
 ('20261127132111','sdl004_staging_permanent_media_deletion'),
 ('20261127134903','sdl004_staging_independent_private_review'),
 ('20261127141339','sdl004_staging_media_sharing_consent'),
 ('20261127141456','sdl004_staging_team_media_publication_hold'),
 ('20261127141823','sdl004_staging_consent_display'),
 ('20261127142528','sdl004_staging_team_publication_activation'),
 ('20261127143917','sdl004_staging_review_inbox_hold'),
 ('20261127144158','sdl004_staging_review_inbox_activation'),
 ('20261127144514','sdl004_staging_shared_download_hold'),
 ('20261127144708','sdl004_staging_shared_download_activation'),
 ('20261217124523','sdl004_auth01_guardian_onboarding_and_hook'),
 ('20261217153908','sdl004_auth02_v5_registration_frozen_r2'),
 ('20261218052908','sdl004_video_consent_voluntary_reacceptance'),
 ('20261218111455','sdl004_staff_directory_cursor'),
 ('20261218111645','sdl004_create_team'),
 ('20261218112249','sdl004_staff_invitations')
), drift AS (
 SELECT * FROM expected FULL JOIN supabase_migrations.schema_migrations m USING(version,name)
 WHERE expected.version IS NULL OR m.version IS NULL
)
SELECT NOT EXISTS(SELECT FROM drift) AS ledger_matches,
 NOT EXISTS(SELECT FROM pg_proc WHERE pronamespace='public'::regnamespace AND
   (proname LIKE 'sdl_pa_%' OR proname='sdl_auth_pa_registration_accept')) AS new_names_clear,
 to_regclass('sdl_rbac_v5.pa_invites') IS NULL AND to_regclass('sdl_rbac_v5.pa_creations') IS NULL
 AND to_regclass('sdl_rbac_v5.pa_receipts') IS NULL AS initial_install,
 NOT EXISTS(SELECT FROM public.organizations WHERE status='active'
  GROUP BY lower(btrim(regexp_replace(name,'[[:space:]]+',' ','g'))) HAVING count(*)>1) AS normalized_names_clear,
 (SELECT md5(prosrc)='df7b125da98fa56cc8714775618244f6' FROM pg_proc
   WHERE oid='public.sdl_auth_before_user_created(jsonb)'::regprocedure) AS hook_matches,
 has_function_privilege('supabase_auth_admin','public.sdl_auth_before_user_created(jsonb)','EXECUTE')
  AND NOT has_function_privilege('anon','public.sdl_auth_before_user_created(jsonb)','EXECUTE')
  AND NOT has_function_privilege('authenticated','public.sdl_auth_before_user_created(jsonb)','EXECUTE') AS hook_restricted,
 EXISTS(SELECT FROM sdl_rbac_v5.onboarding_notices WHERE active AND version='sdl-legal-v1.1-staging-20261217-r2'
   AND digest='80a6360b62d80a2ef28a298fd674440700488f29f4c45ef6934858446ea44957') AS recipient_notice_compatible,
 (SELECT md5(prosrc)='5925ff109f04ec8115700065c3395455' FROM pg_proc
   WHERE oid='public.sdl_v5_create_team(uuid,text,uuid,text)'::regprocedure) AS team_api_matches;
