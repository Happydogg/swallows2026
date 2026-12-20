BEGIN;
REVOKE EXECUTE ON FUNCTION public.sdl_v5_guardian_athletes(uuid,integer),
  public.sdl_v5_guardian_athlete_history(uuid,uuid,uuid,date,date,text[],jsonb,integer)
FROM authenticated;
COMMIT;
