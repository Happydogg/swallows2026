-- Reviewed staging repair. Run only after the SDL-004B athlete and jersey migration.
BEGIN;
SET LOCAL lock_timeout = '5s';

LOCK TABLE public.organizations, public.teams, public.players, public.sdl_club_enrollments,
  public.player_team_memberships, public.athlete_guardians IN SHARE ROW EXCLUSIVE MODE;

DO $$
DECLARE
  teamless_player uuid;
  teamless_athlete uuid;
  existing_club uuid;
  legacy_club uuid;
  legacy_team uuid;
  fallback_team uuid;
BEGIN
  IF to_regclass('public.ptm_team_jersey_normalized_key') IS NULL THEN
    RAISE EXCEPTION 'Apply the SDL-004B team jersey migration first';
  END IF;
  IF (SELECT count(*) FROM public.players WHERE organization_id IS NULL) <> 3 OR EXISTS (
    SELECT FROM public.players p WHERE p.organization_id IS NULL AND (
      p.athlete_id IS NULL
      OR EXISTS (SELECT FROM public.players other WHERE other.athlete_id = p.athlete_id AND other.id <> p.id)
      OR EXISTS (SELECT FROM public.sdl_club_enrollments e WHERE e.athlete_id = p.athlete_id)
      OR EXISTS (SELECT FROM public.player_team_memberships m WHERE m.player_id = p.id)
    )
  ) THEN
    RAISE EXCEPTION 'Unassigned legacy player cohort differs from the reviewed three records';
  END IF;

  BEGIN
    SELECT p.id,p.athlete_id,p.organization_id
      INTO STRICT teamless_player,teamless_athlete,existing_club
    FROM public.players p
    JOIN public.organizations o ON o.id = p.organization_id AND o.status = 'active'
    JOIN public.sdl_club_enrollments e ON e.organization_id = o.id AND e.athlete_id = p.athlete_id
      AND e.status = 'active' AND e.ended_at IS NULL AND e.started_at <= now()
    WHERE NOT EXISTS (
      SELECT FROM public.player_team_memberships m
      WHERE m.player_id = p.id AND m.status = 'active' AND m.end_date IS NULL
    );
  EXCEPTION WHEN NO_DATA_FOUND OR TOO_MANY_ROWS THEN
    RAISE EXCEPTION 'Expected exactly one actively enrolled player without a current team in an existing club';
  END;
  IF NOT EXISTS (
    SELECT FROM public.player_team_memberships m
    WHERE m.player_id = teamless_player AND m.status = 'inactive' AND m.end_date IS NOT NULL
  ) THEN
    RAISE EXCEPTION 'The existing-club player no longer matches the reviewed team history';
  END IF;

  -- An active team assignment can seed parent roles through the deployed roster trigger.
  IF EXISTS (
    SELECT FROM public.athlete_guardians g JOIN public.players p ON p.athlete_id = g.athlete_id
    WHERE g.status = 'verified' AND (p.organization_id IS NULL OR g.athlete_id = teamless_athlete)
  ) THEN
    RAISE EXCEPTION 'Review guardian access before grouping these players';
  END IF;

  IF EXISTS (
    SELECT FROM public.organizations o WHERE o.slug = 'legacy-players-club' OR
      lower(regexp_replace(btrim(o.name), '[[:space:]]+', ' ', 'g')) = 'legacy players club'
  ) OR EXISTS (
    SELECT FROM public.teams t WHERE t.organization_id = existing_club
      AND (t.slug = 'legacy-roster' OR lower(btrim(t.name)) = 'legacy roster')
  ) THEN
    RAISE EXCEPTION 'Reserved legacy club or team name is already used';
  END IF;

  INSERT INTO public.organizations(name,slug,status)
  VALUES ('Legacy Players Club','legacy-players-club','active') RETURNING id INTO legacy_club;
  INSERT INTO public.teams(organization_id,name,slug,status)
  VALUES (legacy_club,'Legacy Players','legacy-players','active') RETURNING id INTO legacy_team;
  INSERT INTO public.teams(organization_id,name,slug,status)
  VALUES (existing_club,'Legacy Roster','legacy-roster','active') RETURNING id INTO fallback_team;

  UPDATE public.players SET organization_id = legacy_club WHERE organization_id IS NULL;
  INSERT INTO public.sdl_club_enrollments(athlete_id,organization_id)
  SELECT athlete_id,legacy_club FROM public.players WHERE organization_id = legacy_club;

  INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status,jersey)
  SELECT id,legacy_team,legacy_club,CURRENT_DATE,'active',jersey
  FROM public.players WHERE organization_id = legacy_club;
  INSERT INTO public.player_team_memberships(player_id,team_id,organization_id,start_date,status,jersey)
  SELECT id,fallback_team,existing_club,CURRENT_DATE,'active',jersey FROM public.players WHERE id = teamless_player;

  INSERT INTO sdl_rbac_v5.events(action,organization_id,team_id,player_id,target_id,reason)
  SELECT 'legacy_player_assigned',legacy_club,legacy_team,id,legacy_team,'Reviewed legacy roster grouping'
  FROM public.players WHERE organization_id = legacy_club;
  INSERT INTO sdl_rbac_v5.events(action,organization_id,team_id,player_id,target_id,reason)
  VALUES ('legacy_player_assigned',existing_club,fallback_team,teamless_player,fallback_team,'Restored a team assignment within the existing club');
END $$;

COMMIT;
