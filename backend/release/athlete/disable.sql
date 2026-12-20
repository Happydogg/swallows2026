-- First-line rollback. Preserve completed enrollments and keep team jersey enforcement intact.
BEGIN;
REVOKE EXECUTE ON FUNCTION
  public.sdl_v5_request_additional_club(uuid,uuid,uuid,text),
  public.sdl_v5_review_additional_club(uuid), public.sdl_v5_revoke_additional_club(uuid),
  public.sdl_v5_approve_additional_club(uuid,text,text), public.sdl_v5_set_team_jersey(uuid,uuid,text,text,text)
FROM authenticated;
UPDATE sdl_rbac_v5.additional_club_requests SET status = 'revoked', preferred_name = NULL WHERE status = 'pending';
COMMIT;
