-- Emergency pause. Keep the team bindings, authorization checks, consent and read access.
BEGIN;
REVOKE EXECUTE ON FUNCTION
  public.sdl_004_pilot_submit_performance(uuid,text,numeric,date,text,uuid,boolean,uuid,uuid),
  public.sdl_004_pilot_submit_team_performance(uuid,uuid,text,numeric,date,text,uuid,boolean,uuid,uuid),
  public.sdl_004_pilot_review_performance(uuid,text,text,integer),
  public.sdl_v5_correct_official(uuid,text,numeric,date,text,uuid,text,uuid),
  public.sdl_004_approve_statistics(uuid,text[])
FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
