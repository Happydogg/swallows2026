-- Staging owner only, after pausing the dispatcher. Retain private audit data.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.sdl_calendar_home(uuid[]),public.sdl_calendar_team(uuid,text,integer),
  public.sdl_calendar_settings(uuid),public.sdl_calendar_configure(uuid,uuid,bigint,uuid),
  public.sdl_calendar_refresh(uuid,uuid) FROM authenticated;
REVOKE EXECUTE ON FUNCTION public.sdl_calendar_job_schedule(timestamptz),public.sdl_calendar_job_claim(),
  public.sdl_calendar_job_finish(uuid,bigint,uuid,jsonb,text) FROM service_role;
LOCK TABLE sdl_calendar.connections IN SHARE ROW EXCLUSIVE MODE;
UPDATE sdl_calendar.connections SET version=version+1,generation=NULL;
DELETE FROM sdl_calendar.jobs;
COMMIT;
