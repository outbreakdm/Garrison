CREATE TABLE "error_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"source" text NOT NULL,
	"level" text NOT NULL,
	"message" text NOT NULL,
	"fingerprint" text NOT NULL,
	"context" text,
	"guild_id" text,
	"user_id" text,
	"detail" text,
	"release" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "error_events_source" CHECK ("error_events"."source" IN ('bot', 'web')),
	CONSTRAINT "error_events_level" CHECK ("error_events"."level" IN ('error', 'warn')),
	CONSTRAINT "error_events_sizes" CHECK (length("error_events"."code") <= 40 AND length("error_events"."message") <= 500 AND length("error_events"."fingerprint") <= 64 AND coalesce(length("error_events"."context"), 0) <= 120 AND coalesce(length("error_events"."detail"), 0) <= 4000 AND coalesce(length("error_events"."release"), 0) <= 64)
);
--> statement-breakpoint
ALTER TABLE "error_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "error_events_code" ON "error_events" USING btree ("code");--> statement-breakpoint
CREATE INDEX "error_events_time" ON "error_events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "error_events_guild" ON "error_events" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "error_events_fingerprint" ON "error_events" USING btree ("fingerprint","created_at");--> statement-breakpoint
-- Staff error log (2026-12-02, docs/ROADMAP.md S1). Least privilege (SECURITY.md): the bot and
-- the dashboard each add their own errors; only the dashboard reads them (the staff pages,
-- which check platform_staff); nobody edits one; operations_prune() removes them after 30 days.
GRANT INSERT ON public.error_events TO garrison_bot;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.error_events_id_seq TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.error_events AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (source = 'bot');--> statement-breakpoint
GRANT SELECT, INSERT ON public.error_events TO garrison_web;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.error_events_id_seq TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.error_events AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.error_events AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (source = 'web');--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.operations_prune() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE removed integer := 0; n integer;
BEGIN
  DELETE FROM public.dashboard_actions
    WHERE created_at < now() - interval '30 days' AND status NOT IN ('pending', 'running');
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  DELETE FROM public.command_latency_hourly WHERE hour < now() - interval '90 days';
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  DELETE FROM public.error_events WHERE created_at < now() - interval '30 days';
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  RETURN removed;
END
$$;
