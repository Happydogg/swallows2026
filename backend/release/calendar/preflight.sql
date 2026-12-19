-- Read-only. Run only on the owner-approved staging project before release.
WITH required(version,name) AS (VALUES
  ('20261127060913','sdl004_v5_roster_discovery'),
  ('20261218111645','sdl004_create_team'),
  ('20261218112249','sdl004_staff_invitations'),
  ('20261219090000','sdl004_pa02_onboarding'),
  ('20261219090100','sdl004_pa03_platform_reads'),
  ('20261219090200','sdl004_pa02_registration_gate')
)
SELECT
  NOT EXISTS (SELECT * FROM required EXCEPT SELECT version,name FROM supabase_migrations.schema_migrations) AS dependencies_recorded,
  NOT EXISTS (SELECT FROM supabase_migrations.schema_migrations WHERE version='20261219090300') AS calendar_unapplied,
  to_regnamespace('sdl_calendar') IS NULL AS calendar_schema_available,
  to_regprocedure('public.sdl_v5_team_settings(uuid,text,boolean,text,uuid)') IS NOT NULL AS team_settings_present,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('sdl_rbac_v5.active_actor()')) AS active_actor_digest,
  (SELECT md5(prosrc) FROM pg_proc WHERE oid=to_regprocedure('sdl_rbac_v5.discovery_team_roles()')) AS discovery_digest;
