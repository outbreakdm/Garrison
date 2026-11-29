CREATE TABLE "bot_votes" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"site" text NOT NULL,
	"vote_key" text NOT NULL,
	"user_id" text NOT NULL,
	"guild_id" text,
	"weight" integer DEFAULT 1 NOT NULL,
	"voted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"rewarded_at" timestamp with time zone,
	"reward_guild_id" text,
	"reward_amount" bigint,
	"reminded_at" timestamp with time zone,
	CONSTRAINT "bot_votes_site" CHECK ("bot_votes"."site" IN ('topgg', 'dbl')),
	CONSTRAINT "bot_votes_weight" CHECK ("bot_votes"."weight" BETWEEN 1 AND 2)
);
--> statement-breakpoint
ALTER TABLE "bot_votes" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "voters" (
	"user_id" text PRIMARY KEY NOT NULL,
	"remind" boolean DEFAULT false NOT NULL,
	"guild_id" text,
	"guild_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "voters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "economy_ledger" DROP CONSTRAINT "economy_ledger_source";--> statement-breakpoint
CREATE UNIQUE INDEX "bot_votes_key" ON "bot_votes" USING btree ("site","vote_key");--> statement-breakpoint
CREATE INDEX "bot_votes_user" ON "bot_votes" USING btree ("user_id","voted_at");--> statement-breakpoint
CREATE INDEX "bot_votes_pending" ON "bot_votes" USING btree ("voted_at") WHERE "bot_votes"."rewarded_at" IS NULL;--> statement-breakpoint
CREATE INDEX "bot_votes_remind" ON "bot_votes" USING btree ("expires_at") WHERE "bot_votes"."reminded_at" IS NULL;--> statement-breakpoint
ALTER TABLE "economy_ledger" ADD CONSTRAINT "economy_ledger_source" CHECK ("economy_ledger"."source" IN ('chat', 'voice', 'daily', 'level', 'give', 'take', 'pay_in', 'pay_out', 'buy', 'refund', 'vote'));--> statement-breakpoint
-- Votes for Garrison on bot lists (2026-11-28). Least privilege (SECURITY.md): the dashboard
-- records votes from the lists' webhooks (and reads and erases a member's own, for Download
-- and Erase your data); the bot reads them, marks them paid and reminded, and keeps each
-- voter's reminder choice and the server they opened /vote in.
GRANT SELECT, INSERT, DELETE ON public.bot_votes TO garrison_web;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.bot_votes_id_seq TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.bot_votes AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.bot_votes AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_web_delete" ON public.bot_votes AS PERMISSIVE FOR DELETE TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, DELETE ON public.voters TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.voters AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_delete" ON public.voters AS PERMISSIVE FOR DELETE TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT, UPDATE (rewarded_at, reward_guild_id, reward_amount, reminded_at) ON public.bot_votes TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.bot_votes AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.bot_votes AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
GRANT SELECT, INSERT (user_id, remind, guild_id, guild_at, updated_at), UPDATE (remind, guild_id, guild_at, updated_at) ON public.voters TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.voters AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_insert" ON public.voters AS PERMISSIVE FOR INSERT TO garrison_bot WITH CHECK (true);--> statement-breakpoint
CREATE POLICY "garrison_bot_update" ON public.voters AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);
