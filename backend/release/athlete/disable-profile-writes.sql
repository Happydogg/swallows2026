-- First-line stop. Preserve scoped approvals, snapshots, assignments and consent.
BEGIN;
REVOKE EXECUTE ON FUNCTION public.sdl_v5_review_club_profile(uuid,boolean,jsonb),
  public.sdl_v5_review_team_profile(uuid,uuid,boolean,jsonb),
  public.sdl_004_pilot_approve_profile(uuid,boolean),
  public.sdl_v5_set_team_profile(uuid,uuid,text,text,text,text,text)
FROM PUBLIC,anon,authenticated,service_role;
COMMIT;
