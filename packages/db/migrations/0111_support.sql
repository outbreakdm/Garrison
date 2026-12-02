CREATE TABLE "staff_notes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" text NOT NULL,
	"body" text NOT NULL,
	"staff_id" text NOT NULL,
	"staff_name" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_notes_kind" CHECK ("staff_notes"."target_kind" IN ('guild', 'user')),
	CONSTRAINT "staff_notes_sizes" CHECK (length("staff_notes"."body") BETWEEN 1 AND 1000 AND length("staff_notes"."target_id") <= 20 AND length("staff_notes"."staff_name") <= 100)
);
--> statement-breakpoint
ALTER TABLE "staff_notes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "staff_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"help_url" text,
	"updated_by" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_replies_sizes" CHECK (length("staff_replies"."title") BETWEEN 1 AND 100 AND length("staff_replies"."body") BETWEEN 1 AND 2000 AND coalesce(length("staff_replies"."help_url"), 0) <= 300)
);
--> statement-breakpoint
ALTER TABLE "staff_replies" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "staff_notes_target" ON "staff_notes" USING btree ("target_kind","target_id","created_at");--> statement-breakpoint
-- Staff support tools S6 (2026-12-02, docs/ROADMAP.md): the support workflow. Notes and saved
-- replies are staff-only pages' data: the dashboard reads and writes them; notes are never
-- edited or removed (a later note corrects an earlier one).
GRANT SELECT, INSERT ON public.staff_notes TO garrison_web;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.staff_notes_id_seq TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.staff_notes AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.staff_notes AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.staff_replies TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.staff_replies AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.staff_replies AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.staff_replies AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_delete" ON public.staff_replies AS PERMISSIVE FOR DELETE TO garrison_web USING (true);--> statement-breakpoint
INSERT INTO public.staff_replies (title, body, help_url, updated_by) VALUES
  ('Commands don''t show up',
   'Slash commands come with Garrison itself. If they''re missing: make sure Garrison is still in the server, that the people who can''t see them have Use Application Commands in that channel, and restart Discord (Ctrl+R) once. If it''s still missing, re-add Garrison with the invite link from the dashboard: nothing is lost.',
   NULL, 'garrison'),
  ('Garrison can''t give a role',
   'Discord only lets a bot give roles below its own highest role. In Server Settings → Roles, drag Garrison''s role above the roles it should give, then try again. The dashboard''s health check (Overview → Run again) confirms it.',
   NULL, 'garrison'),
  ('Missing permissions',
   'Garrison is missing a permission it needs here. The quickest fix is to re-add it with the invite link on the dashboard: Discord keeps everything else and only adds what''s missing. The health check lists exactly which ones.',
   NULL, 'garrison'),
  ('Send us the reference',
   'Sorry about that. The error message ends with a short reference (six letters and numbers in Discord, or digits on the dashboard). Send it to us and we can see exactly what went wrong.',
   NULL, 'garrison'),
  ('A part is paused',
   'We''ve paused that part of Garrison for a moment while we fix something. Everything else keeps working, and nothing you set up is lost. We''ll post here when it''s back.',
   NULL, 'garrison');--> statement-breakpoint
-- Erase a server's data at its owner's request. Staff only, and only once Garrison has left
-- (an erase while it's still in would quietly break the server), and never a server paying
-- through Stripe (cancel first). Every table keyed by guild_id is emptied for that server,
-- except payment records (guild_plans, supply_grants) and AI cost records (ai_usage), which
-- the accounts need. They hang off the guilds row (cascade), so that row stays as
-- a tombstone with its name erased. The staff audit and blocks key on target_id: kept.
CREATE OR REPLACE FUNCTION public.staff_erase_guild(p_actor text, p_guild text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  removed integer := 0;
  n integer;
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_actor) THEN
    RAISE EXCEPTION 'staff_erase_guild: % is not staff', p_actor USING ERRCODE = '42501';
  END IF;
  IF p_guild !~ '^[0-9]{17,20}$' THEN
    RAISE EXCEPTION 'staff_erase_guild: bad server ID' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.guilds g WHERE g.id = p_guild AND g.left_at IS NULL) THEN
    RAISE EXCEPTION 'staff_erase_guild: Garrison is still in that server' USING ERRCODE = '22023';
  END IF;
  IF EXISTS (SELECT 1 FROM public.guild_plans p WHERE p.guild_id = p_guild AND p.source::text = 'stripe'
      AND p.plan = 'pro') THEN
    RAISE EXCEPTION 'staff_erase_guild: that server pays through Stripe' USING ERRCODE = '22023';
  END IF;
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb
      ON tb.table_schema = c.table_schema AND tb.table_name = c.table_name
    WHERE c.table_schema = 'public' AND c.column_name = 'guild_id' AND tb.table_type = 'BASE TABLE'
      AND c.table_name NOT IN ('guild_plans', 'supply_grants', 'ai_usage', 'guilds')
  LOOP
    EXECUTE format('DELETE FROM public.%I WHERE guild_id = $1', t) USING p_guild;
    GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  END LOOP;
  UPDATE public.guilds SET name = 'Erased server', case_counter = 0 WHERE id = p_guild;
  RETURN removed;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_erase_guild(text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_erase_guild(text, text) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_erase_guild(text, text) FROM anon, authenticated';
  END IF;
END
$$;
