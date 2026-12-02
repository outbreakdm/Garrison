CREATE TABLE "job_runs" (
	"name" text PRIMARY KEY NOT NULL,
	"every_ms" integer NOT NULL,
	"last_started_at" timestamp with time zone,
	"last_ok_at" timestamp with time zone,
	"last_error_at" timestamp with time zone,
	"last_error" text,
	"last_ms" integer,
	"runs" bigint DEFAULT 0 NOT NULL,
	"errors" bigint DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_runs_sizes" CHECK (length("job_runs"."name") <= 80 AND coalesce(length("job_runs"."last_error"), 0) <= 500)
);
--> statement-breakpoint
ALTER TABLE "job_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "releases" (
	"component" text NOT NULL,
	"version" text NOT NULL,
	"first_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "releases_component_version_pk" PRIMARY KEY("component","version"),
	CONSTRAINT "releases_component" CHECK ("releases"."component" IN ('bot', 'web')),
	CONSTRAINT "releases_version" CHECK (length("releases"."version") BETWEEN 1 AND 64)
);
--> statement-breakpoint
ALTER TABLE "releases" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "webhook_health" (
	"source" text PRIMARY KEY NOT NULL,
	"last_ok_at" timestamp with time zone,
	"last_fail_at" timestamp with time zone,
	"last_fail" text,
	"fails_in_row" integer DEFAULT 0 NOT NULL,
	"oks" bigint DEFAULT 0 NOT NULL,
	"fails" bigint DEFAULT 0 NOT NULL,
	CONSTRAINT "webhook_health_source" CHECK ("webhook_health"."source" IN ('stripe', 'twitch', 'topgg', 'dbl')),
	CONSTRAINT "webhook_health_sizes" CHECK (coalesce(length("webhook_health"."last_fail"), 0) <= 300)
);
--> statement-breakpoint
ALTER TABLE "webhook_health" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Staff support tools S4 (2026-12-02, docs/ROADMAP.md): system health. Least privilege: the
-- bot keeps its own job rows and records its own versions; the dashboard keeps the webhook
-- rows (it receives them) and records its own versions; only the dashboard reads them all.
GRANT SELECT, INSERT, UPDATE ON public.job_runs TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.job_runs AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.job_runs AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.job_runs AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT ON public.job_runs TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.job_runs AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE ON public.webhook_health TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.webhook_health AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.webhook_health AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.webhook_health AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT ON public.releases TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.releases AS PERMISSIVE FOR SELECT TO garrison_bot USING (component = 'bot');--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.releases AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (component = 'bot');--> statement-breakpoint
GRANT SELECT, INSERT ON public.releases TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.releases AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.releases AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (component = 'web');
