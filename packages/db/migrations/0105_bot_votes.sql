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
	"reward_supplies" integer,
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
CREATE POLICY "garrison_bot_update" ON public.voters AS PERMISSIVE FOR UPDATE TO garrison_bot USING (true) WITH CHECK (true);--> statement-breakpoint
-- AI assistant supplies from votes (votes.ts VOTE_SUPPLIES): the server a vote was claimed for
-- gets 10, at most 100 a month (UTC) per server, as a free grant used after the monthly pool
-- like a pack, for 30 days. Only this function can grant them, so the numbers hold even if
-- the bot is misused: it needs a vote the bot already claimed for that server, gives once per
-- vote, and is serialized per server so two votes at once can't pass the cap.
CREATE OR REPLACE FUNCTION public.grant_vote_supplies(vote bigint, guild text)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE
  voter text;
  given integer;
  amount integer;
BEGIN
  IF guild !~ '^[0-9]{17,20}$' THEN
    RETURN 0;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext('vote-supplies:' || guild));
  SELECT v.user_id INTO voter FROM public.bot_votes v
  WHERE v.id = vote AND v.reward_guild_id = guild AND v.rewarded_at IS NOT NULL
    AND v.reward_supplies IS NULL;
  IF voter IS NULL THEN
    RETURN 0;
  END IF;
  SELECT coalesce(sum(g.supplies), 0) INTO given FROM public.supply_grants g
  WHERE g.guild_id = guild AND g.pack = 'vote'
    AND g.created_at >= date_trunc('month', now() AT TIME ZONE 'UTC') AT TIME ZONE 'UTC';
  amount := least(10, greatest(0, 100 - given));
  UPDATE public.bot_votes SET reward_supplies = amount WHERE id = vote;
  IF amount = 0 THEN
    RETURN 0;
  END IF;
  INSERT INTO public.supply_grants (guild_id, pack, supplies, amount_cents, bought_by,
    stripe_session_id, expires_at)
  VALUES (guild, 'vote', amount, 0, left(voter, 20), 'vote:' || vote, now() + interval '30 days')
  ON CONFLICT (stripe_session_id) DO NOTHING;
  RETURN CASE WHEN FOUND THEN amount ELSE 0 END;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.grant_vote_supplies(bigint, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.grant_vote_supplies(bigint, text) TO garrison_bot;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.grant_vote_supplies(bigint, text) FROM anon, authenticated';
  END IF;
END
$$;
