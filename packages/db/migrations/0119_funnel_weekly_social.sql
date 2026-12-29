-- Funnel, weekly owner summary and public counts (2026-12-29). Numbered 0119 because 0118
-- may be taken by a parallel pull request.
CREATE TABLE "funnel_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"guild_id" text NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "funnel_events_kind" CHECK ("funnel_events"."kind" IN ('setup_completed', 'first_ai_build', 'first_group_or_raid', 'supply_pack', 'upgraded', 'ran_out_of_supplies')),
	CONSTRAINT "funnel_events_guild" CHECK ("funnel_events"."guild_id" ~ '^[0-9]+$')
);
--> statement-breakpoint
ALTER TABLE "funnel_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "weekly_summary_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"last_sent_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "weekly_summary_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "bot_status" ADD COLUMN "guild_count" integer;--> statement-breakpoint
ALTER TABLE "bot_status" ADD COLUMN "member_count" integer;--> statement-breakpoint
ALTER TABLE "funnel_events" ADD CONSTRAINT "funnel_events_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "weekly_summary_settings" ADD CONSTRAINT "weekly_summary_settings_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "funnel_events_guild_kind" ON "funnel_events" USING btree ("guild_id","kind");--> statement-breakpoint
CREATE INDEX "funnel_events_kind_at" ON "funnel_events" USING btree ("kind","at");--> statement-breakpoint
-- First occurrence per server. The Stripe webhook logs in as garrison_billing, which can
-- only call functions, so recording goes through this one. Bot and dashboard use it too.
CREATE OR REPLACE FUNCTION public.record_funnel_event(guild text, event_kind text)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF guild IS NULL OR guild !~ '^[0-9]+$' OR event_kind IS NULL OR event_kind NOT IN (
    'setup_completed', 'first_ai_build', 'first_group_or_raid', 'supply_pack', 'upgraded',
    'ran_out_of_supplies'
  ) THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.guilds g WHERE g.id = guild) THEN
    RETURN false;
  END IF;
  INSERT INTO public.funnel_events (guild_id, kind) VALUES (guild, event_kind)
  ON CONFLICT (guild_id, kind) DO NOTHING;
  RETURN FOUND;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.record_funnel_event(text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_funnel_event(text, text) TO garrison_bot;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_funnel_event(text, text) TO garrison_web;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.record_funnel_event(text, text) TO garrison_billing;--> statement-breakpoint
GRANT SELECT ON public.funnel_events TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.funnel_events AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, INSERT (guild_id, enabled, last_sent_at, updated_at), UPDATE (enabled, last_sent_at, updated_at) ON public.weekly_summary_settings TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.weekly_summary_settings AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.weekly_summary_settings AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.weekly_summary_settings AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT (guild_id, enabled, last_sent_at, updated_at), UPDATE (enabled, updated_at) ON public.weekly_summary_settings TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.weekly_summary_settings AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.weekly_summary_settings AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.weekly_summary_settings AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT UPDATE (guild_count, member_count) ON public.bot_status TO garrison_bot;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON public.funnel_events FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON public.weekly_summary_settings FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.record_funnel_event(text, text) FROM anon, authenticated';
  END IF;
END
$$;
