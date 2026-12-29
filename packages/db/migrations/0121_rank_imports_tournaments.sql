ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'ranks_import';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'ranks_import_undo';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'tournament_create';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'tournament_start';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'tournament_confirm';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'tournament_cancel';--> statement-breakpoint
ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'scrim_cancel';--> statement-breakpoint
CREATE TABLE "rank_import_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"source" text NOT NULL,
	"mode" text NOT NULL,
	"keep_higher" boolean DEFAULT true NOT NULL,
	"rows" jsonb NOT NULL,
	"skipped" integer DEFAULT 0 NOT NULL,
	"created_by_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"applied_at" timestamp with time zone,
	CONSTRAINT "rank_import_drafts_source" CHECK ("rank_import_drafts"."source" IN ('csv', 'mee6', 'lurkr')),
	CONSTRAINT "rank_import_drafts_mode" CHECK ("rank_import_drafts"."mode" IN ('keep_levels', 'keep_xp'))
);
--> statement-breakpoint
ALTER TABLE "rank_import_drafts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "rank_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"source" text NOT NULL,
	"mode" text NOT NULL,
	"members" integer NOT NULL,
	"snapshot" jsonb NOT NULL,
	"applied_by_id" text NOT NULL,
	"applied_by_name" text NOT NULL,
	"applied_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	"undone_by_id" text,
	CONSTRAINT "rank_imports_source" CHECK ("rank_imports"."source" IN ('csv', 'mee6', 'lurkr')),
	CONSTRAINT "rank_imports_mode" CHECK ("rank_imports"."mode" IN ('keep_levels', 'keep_xp'))
);
--> statement-breakpoint
ALTER TABLE "rank_imports" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "scrims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"message_id" text,
	"host_id" text NOT NULL,
	"home_name" text NOT NULL,
	"away_name" text NOT NULL,
	"away_captain_id" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"timezone" text NOT NULL,
	"note" text,
	"status" text DEFAULT 'pending' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "scrims_status" CHECK ("scrims"."status" IN ('pending', 'accepted', 'declined', 'cancelled')),
	CONSTRAINT "scrims_names" CHECK (length("scrims"."home_name") BETWEEN 1 AND 32 AND length("scrims"."away_name") BETWEEN 1 AND 32)
);
--> statement-breakpoint
ALTER TABLE "scrims" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tournament_entrants" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tournament_id" uuid NOT NULL,
	"captain_id" text NOT NULL,
	"name" text NOT NULL,
	"seed" integer,
	"signed_up_at" timestamp with time zone DEFAULT now() NOT NULL,
	"left_at" timestamp with time zone,
	CONSTRAINT "tournament_entrants_name" CHECK (length("tournament_entrants"."name") BETWEEN 1 AND 32)
);
--> statement-breakpoint
ALTER TABLE "tournament_entrants" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tournament_matches" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tournament_id" uuid NOT NULL,
	"round" integer NOT NULL,
	"slot" integer NOT NULL,
	"home_id" uuid,
	"away_id" uuid,
	"winner_id" uuid,
	"status" text DEFAULT 'pending' NOT NULL,
	"reported_by_id" text,
	"reported_winner_id" uuid,
	"confirmed_by_id" text,
	"confirmed_at" timestamp with time zone,
	CONSTRAINT "tournament_matches_status" CHECK ("tournament_matches"."status" IN ('pending', 'reported', 'confirmed', 'bye'))
);
--> statement-breakpoint
ALTER TABLE "tournament_matches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "tournaments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"guild_id" text NOT NULL,
	"channel_id" text NOT NULL,
	"message_id" text,
	"host_id" text NOT NULL,
	"title" text NOT NULL,
	"kind" text NOT NULL,
	"format" text NOT NULL,
	"status" text DEFAULT 'signup' NOT NULL,
	"max_entrants" integer NOT NULL,
	"champion_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	CONSTRAINT "tournaments_kind" CHECK ("tournaments"."kind" IN ('players', 'teams')),
	CONSTRAINT "tournaments_format" CHECK ("tournaments"."format" IN ('single_elim', 'round_robin')),
	CONSTRAINT "tournaments_status" CHECK ("tournaments"."status" IN ('signup', 'live', 'done', 'cancelled')),
	CONSTRAINT "tournaments_title" CHECK (length("tournaments"."title") BETWEEN 1 AND 80)
);
--> statement-breakpoint
ALTER TABLE "tournaments" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "rank_import_drafts" ADD CONSTRAINT "rank_import_drafts_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_imports" ADD CONSTRAINT "rank_imports_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scrims" ADD CONSTRAINT "scrims_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_entrants" ADD CONSTRAINT "tournament_entrants_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_tournament_id_tournaments_id_fk" FOREIGN KEY ("tournament_id") REFERENCES "public"."tournaments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_home_id_tournament_entrants_id_fk" FOREIGN KEY ("home_id") REFERENCES "public"."tournament_entrants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_away_id_tournament_entrants_id_fk" FOREIGN KEY ("away_id") REFERENCES "public"."tournament_entrants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournament_matches" ADD CONSTRAINT "tournament_matches_winner_id_tournament_entrants_id_fk" FOREIGN KEY ("winner_id") REFERENCES "public"."tournament_entrants"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tournaments" ADD CONSTRAINT "tournaments_guild_id_guilds_id_fk" FOREIGN KEY ("guild_id") REFERENCES "public"."guilds"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rank_import_drafts_guild" ON "rank_import_drafts" USING btree ("guild_id","created_at");--> statement-breakpoint
CREATE INDEX "rank_imports_guild" ON "rank_imports" USING btree ("guild_id","applied_at");--> statement-breakpoint
CREATE INDEX "scrims_guild_starts" ON "scrims" USING btree ("guild_id","starts_at");--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_entrants_captain" ON "tournament_entrants" USING btree ("tournament_id","captain_id") WHERE "tournament_entrants"."left_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_entrants_name" ON "tournament_entrants" USING btree ("tournament_id","name") WHERE "tournament_entrants"."left_at" IS NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "tournament_matches_slot" ON "tournament_matches" USING btree ("tournament_id","round","slot");--> statement-breakpoint
CREATE INDEX "tournaments_guild" ON "tournaments" USING btree ("guild_id","created_at");--> statement-breakpoint
-- Least privilege (SECURITY.md). The dashboard writes a preview draft and reads everything;
-- the bot applies and undoes imports, and runs tournaments and scrims. No DELETE.
GRANT SELECT, INSERT ON public.rank_import_drafts TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.rank_import_drafts AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.rank_import_drafts AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, UPDATE (applied_at) ON public.rank_import_drafts TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.rank_import_drafts AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT ON public.rank_imports TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.rank_imports AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (undone_at, undone_by_id) ON public.rank_imports TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.rank_imports AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT ON public.tournaments, public.tournament_entrants, public.tournament_matches, public.scrims TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.tournaments AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.tournament_entrants AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.tournament_matches AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.scrims AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (channel_id, message_id, title, status, champion_id, started_at) ON public.tournaments TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.tournaments AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (name, seed, left_at) ON public.tournament_entrants TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.tournament_entrants AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (home_id, away_id, winner_id, status, reported_by_id, reported_winner_id, confirmed_by_id, confirmed_at) ON public.tournament_matches TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.tournament_matches AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE (message_id, status) ON public.scrims TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_access" ON public.scrims AS PERMISSIVE FOR ALL TO garrison_bot USING (true) WITH CHECK (true);
