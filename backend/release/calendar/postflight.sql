-- Read-only. All booleans must be true.
WITH endpoints(signature, grant_role) AS (VALUES
  ('public.sdl_calendar_home(uuid[])','authenticated'),
  ('public.sdl_calendar_team(uuid,text,integer)','authenticated'),
  ('public.sdl_calendar_settings(uuid)','authenticated'),
  ('public.sdl_calendar_configure(uuid,uuid,bigint,uuid)','authenticated'),
  ('public.sdl_calendar_refresh(uuid,uuid)','authenticated'),
  ('public.sdl_calendar_job_schedule(timestamptz)','service_role'),
  ('public.sdl_calendar_job_claim()','service_role'),
  ('public.sdl_calendar_job_finish(uuid,bigint,uuid,jsonb,text)','service_role')
)
SELECT
  coalesce(bool_and(
    has_function_privilege(grant_role,to_regprocedure(signature),'EXECUTE')
    AND NOT has_function_privilege('anon',to_regprocedure(signature),'EXECUTE')
    AND NOT has_function_privilege(
      CASE grant_role WHEN 'authenticated' THEN 'service_role' ELSE 'authenticated' END,
      to_regprocedure(signature),'EXECUTE')
    AND to_regprocedure(signature) IS NOT NULL
  ),false) AS expected_rpc_grants,
  NOT has_schema_privilege('authenticated','sdl_calendar','USAGE')
    AND NOT has_schema_privilege('anon','sdl_calendar','USAGE')
    AND NOT has_schema_privilege('service_role','sdl_calendar','USAGE') AS private_schema,
  (SELECT count(*)=5 AND bool_and(relrowsecurity) FROM pg_class
    WHERE relnamespace='sdl_calendar'::regnamespace AND relkind='r') AS calendar_rls
FROM endpoints;
