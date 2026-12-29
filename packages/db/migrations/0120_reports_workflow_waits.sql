-- Member reports and workflow wait steps. Follows 0119. 0118 stays reserved if a parallel
-- pull request still needs that number.
ALTER TYPE "public"."settings_module" ADD VALUE 'reports';--> statement-breakpoint
CREATE TABLE "report_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"channel_id" text,
	"staff_role_id" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "report_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "member_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"reporter_id" text NOT NULL,
	"reporter_tag" text NOT NULL,
	"target_id" text NOT NULL,
	"target_tag" text NOT NULL,
	"channel_id" text,
	"message_id" text,
	"snippet" text,
	"reason" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"case_number" integer,
	"handled_by" text,
	"handled_at" timestamp with time zone,
	"staff_channel_id" text,
	"staff_message_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "member_reports_status" CHECK ("member_reports"."status" IN ('open', 'dismissed', 'warned', 'timed_out', 'message_deleted')),
	CONSTRAINT "member_reports_reason" CHECK (length("member_reports"."reason") BETWEEN 1 AND 500)
);
--> statement-breakpoint
ALTER TABLE "member_reports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workflow_waits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"workflow_id" text NOT NULL,
	"workflow_name" text NOT NULL,
	"user_id" text NOT NULL,
	"username" text NOT NULL,
	"step_index" integer NOT NULL,
	"resume_at" timestamp with time zone NOT NULL,
	"steps" jsonb NOT NULL,
	"vars" jsonb NOT NULL,
	"problems" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workflow_waits" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "report_settings" ADD CONSTRAINT "report_settings_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "member_reports" ADD CONSTRAINT "member_reports_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_waits" ADD CONSTRAINT "workflow_waits_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "member_reports_guild" ON "member_reports" USING btree ("guild_id","status","created_at");--> statement-breakpoint
CREATE INDEX "member_reports_reporter" ON "member_reports" USING btree ("guild_id","reporter_id","created_at");--> statement-breakpoint
CREATE INDEX "workflow_waits_due" ON "workflow_waits" USING btree ("resume_at");--> statement-breakpoint
CREATE UNIQUE INDEX "workflow_waits_open" ON "workflow_waits" USING btree ("guild_id","workflow_id","user_id");--> statement-breakpoint
-- Least privilege. The dashboard edits report settings (history in settings_changes) and
-- reads reports. The bot stores reports, handles them, and keeps workflow waits until they resume.
GRANT SELECT ON public.report_settings TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.report_settings AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
GRANT SELECT, INSERT (guild_id, enabled, channel_id, staff_role_id, updated_at), UPDATE (enabled, channel_id, staff_role_id, updated_at) ON public.report_settings TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.report_settings AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.report_settings AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.report_settings AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (status, case_number, handled_by, handled_at, staff_channel_id, staff_message_id) ON public.member_reports TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.member_reports AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.member_reports AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.member_reports AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, UPDATE (status, handled_by, handled_at) ON public.member_reports TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.member_reports AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.member_reports AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workflow_waits TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.workflow_waits AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.workflow_waits AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.workflow_waits AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_delete" ON public.workflow_waits AS PERMISSIVE FOR DELETE TO garrison_bot USING (true);
