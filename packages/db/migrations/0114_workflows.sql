ALTER TYPE "public"."settings_module" ADD VALUE 'workflows';--> statement-breakpoint
CREATE TABLE "workflow_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"workflow_id" text NOT NULL,
	"workflow_name" text NOT NULL,
	"user_id" text NOT NULL,
	"username" text NOT NULL,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "workflow_runs" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "workflow_settings" (
	"guild_id" text PRIMARY KEY NOT NULL,
	"workflows" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workflows_list" CHECK (jsonb_typeof("workflow_settings"."workflows") = 'array' AND jsonb_array_length("workflow_settings"."workflows") <= 25)
);
--> statement-breakpoint
ALTER TABLE "workflow_settings" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workflow_settings" ADD CONSTRAINT "workflow_settings_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workflow_runs_guild" ON "workflow_runs" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "workflow_runs_age" ON "workflow_runs" USING btree ("created_at");--> statement-breakpoint
-- Least privilege (SECURITY.md). The dashboard edits workflows (with history in settings_changes)
-- and reads their runs; the bot reads the list (and writes it when it applies an AI assistant
-- plan), records each run, and prunes runs after 30 days.
GRANT SELECT, INSERT (guild_id, workflows, updated_at), UPDATE (workflows, updated_at) ON public.workflow_settings TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.workflow_settings AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.workflow_settings AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.workflow_settings AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT (guild_id, workflows, updated_at), UPDATE (workflows, updated_at) ON public.workflow_settings TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.workflow_settings AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.workflow_settings AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.workflow_settings AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON public.workflow_runs TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.workflow_runs AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.workflow_runs AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_delete" ON public.workflow_runs AS PERMISSIVE FOR DELETE TO garrison_bot USING (true);--> statement-breakpoint
GRANT SELECT ON public.workflow_runs TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.workflow_runs AS PERMISSIVE FOR SELECT TO garrison_web USING (true);
