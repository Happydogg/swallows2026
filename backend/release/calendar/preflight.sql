-- Read-only. Run only on the owner-approved staging project before release.
-- These are actual hosted ledger IDs. Source filenames differ for PA-02/03.
WITH required(version,name) AS (VALUES
  ('20261127060913','sdl004_v5_roster_discovery'),
  ('20261218111645','sdl004_create_team'),
  ('20261218112249','sdl004_staff_invitations'),
  ('20261218182147','sdl004_pa02_onboarding'),
  ('20261218182153','sdl004_pa03_platform_reads'),
  ('20261218182200','sdl004_pa02_registration_gate')
), reviewed_functions(signature, body_md5) AS (VALUES
  ('sdl_rbac_v5.active_actor()','65dd3ab9f91b2571ce1af5a0d376a4b1'),
  ('sdl_rbac_v5.discovery_team_roles()','b64ece5118799d7eb3cd9b5822e1ec53'),
  ('public.sdl_pa_create_club(text,uuid,text)','987f01f6b65534450c039276a3688cae'),
  ('public.sdl_pa_activity(bigint,integer)','b3ee2881b7dd58fb2ac5afb220c70359'),
  ('public.sdl_auth_before_user_created(jsonb)','46b116ef7dff0c77cb9f2513a8f76cdc')
)
SELECT
  NOT EXISTS (SELECT * FROM required EXCEPT SELECT version,name FROM supabase_migrations.schema_migrations) AS dependencies_recorded,
  NOT EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20261219090300' OR name='sdl004_calendar') AS calendar_unapplied,
  to_regnamespace('sdl_calendar') IS NULL AS calendar_schema_available,
  to_regprocedure('public.sdl_v5_team_settings(uuid,text,boolean,text,uuid)') IS NOT NULL AS team_settings_present,
  NOT EXISTS (
    SELECT FROM reviewed_functions AS r
    LEFT JOIN pg_proc AS p ON p.oid=to_regprocedure(r.signature)
    WHERE md5(p.prosrc) IS DISTINCT FROM r.body_md5
  ) AS reviewed_function_bodies_match;
