-- Read only, after all three candidate migrations. Expect all checks true.
WITH api AS (
 SELECT oid,proname,prosecdef FROM pg_proc WHERE pronamespace='public'::regnamespace AND
   (left(proname,7)='sdl_pa_' OR proname='sdl_auth_pa_registration_accept')
), objects AS (
 SELECT oid,relkind,relrowsecurity FROM pg_class WHERE relnamespace='sdl_rbac_v5'::regnamespace
 AND relname IN ('pa_creations','pa_invites','pa_receipts','pa_accounts')
)
SELECT (SELECT count(*)=15 AND bool_and(prosecdef AND has_function_privilege('authenticated',oid,'EXECUTE')
 AND has_function_privilege('anon',oid,'EXECUTE')=(proname='sdl_auth_pa_registration_accept')
 AND NOT has_function_privilege('service_role',oid,'EXECUTE')) FROM api) AS rpc_grants,
 (SELECT count(*)=4 AND bool_and((relkind='v' OR relrowsecurity)
 AND NOT has_table_privilege('anon',oid,'SELECT,INSERT,UPDATE,DELETE')
 AND NOT has_table_privilege('authenticated',oid,'SELECT,INSERT,UPDATE,DELETE')) FROM objects) AS private_objects,
 NOT EXISTS(SELECT FROM pg_proc WHERE pronamespace='sdl_rbac_v5'::regnamespace AND left(proname,3)='pa_'
 AND (has_function_privilege('anon',oid,'EXECUTE') OR has_function_privilege('authenticated',oid,'EXECUTE'))) AS helpers_private,
 (SELECT strpos(prosrc,'sdl_rbac_v5.pa_receipts')>0 AND strpos(prosrc,'sdl_rbac_v5.staff_registration_receipts')>0
  AND strpos(prosrc,'sdl_rbac_v5.registration_acceptances')>0 AND has_function_privilege('supabase_auth_admin',oid,'EXECUTE')
  AND NOT has_function_privilege('anon',oid,'EXECUTE') AND NOT has_function_privilege('authenticated',oid,'EXECUTE')
  FROM pg_proc WHERE oid='public.sdl_auth_before_user_created(jsonb)'::regprocedure) AS hook_scope;
