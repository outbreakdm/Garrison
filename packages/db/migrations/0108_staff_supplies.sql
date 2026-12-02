-- Staff support tools S3 (2026-12-02, docs/ROADMAP.md): Garrison staff give a server AI
-- assistant supplies, to make up for a problem on our side. Only staff, 1 to 1,000 at a time,
-- lasting 30 days, used after the monthly pool like a pack. Recorded as a free grant
-- (pack 'staff', 0 cents) with who gave it; the staff audit keeps why.
CREATE OR REPLACE FUNCTION public.staff_grant_supplies(actor text, guild text, amount integer)
RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE made uuid;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = actor) THEN
    RAISE EXCEPTION 'staff_grant_supplies: % is not staff', actor USING ERRCODE = '42501';
  END IF;
  IF amount IS NULL OR amount < 1 OR amount > 1000 THEN
    RAISE EXCEPTION 'staff_grant_supplies: 1 to 1000 supplies' USING ERRCODE = '22023';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.guilds g WHERE g.id = guild) THEN
    RAISE EXCEPTION 'staff_grant_supplies: unknown server' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.supply_grants (guild_id, pack, supplies, amount_cents, bought_by,
    stripe_session_id, expires_at)
  VALUES (guild, 'staff', amount, 0, left(actor, 20), 'staff:' || gen_random_uuid(),
    now() + interval '30 days')
  RETURNING id INTO made;
  RETURN made;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_grant_supplies(text, text, integer) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_grant_supplies(text, text, integer) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_grant_supplies(text, text, integer) FROM anon, authenticated';
  END IF;
END
$$;
