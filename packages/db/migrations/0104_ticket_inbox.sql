ALTER TYPE "public"."dashboard_action_kind" ADD VALUE IF NOT EXISTS 'ticket_reply';--> statement-breakpoint
ALTER TABLE "ticket_settings" ADD COLUMN "ratings" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "ticket_settings" ADD COLUMN "reply_target_minutes" integer DEFAULT 60 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "first_claimed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "staff_messages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "member_messages" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "held_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "hold_reason" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "held_by_name" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "reopen_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "rating" integer;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "rating_comment" text;--> statement-breakpoint
ALTER TABLE "tickets" ADD COLUMN "rated_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "tickets_guild_opened" ON "tickets" USING btree ("guild_id","opened_at");--> statement-breakpoint
ALTER TABLE "ticket_settings" ADD CONSTRAINT "ticket_reply_target" CHECK ("ticket_settings"."reply_target_minutes" BETWEEN 5 AND 10080);--> statement-breakpoint
ALTER TABLE "tickets" ADD CONSTRAINT "tickets_rating" CHECK ("tickets"."rating" IS NULL OR "tickets"."rating" BETWEEN 1 AND 5);--> statement-breakpoint
-- The ticket inbox (2026-11-28): tickets can be put on hold, staff reply from the dashboard
-- (ticket_reply), members can rate the help, and analytics read per-ticket timings. Existing
-- tickets get their message split and first claim from their transcripts.
UPDATE "tickets" t SET
  "staff_messages" = (SELECT count(*) FROM "ticket_messages" m WHERE m."ticket_id" = t."id" AND m."kind" = 'message' AND m."staff"),
  "member_messages" = (SELECT count(*) FROM "ticket_messages" m WHERE m."ticket_id" = t."id" AND m."kind" = 'message' AND NOT m."staff"),
  "first_claimed_at" = CASE WHEN t."claimed_by" IS NULL THEN NULL ELSE coalesce(
    (SELECT min(m."created_at") FROM "ticket_messages" m WHERE m."ticket_id" = t."id" AND m."kind" = 'event' AND m."content" LIKE '% claimed this ticket%'),
    t."opened_at") END;--> statement-breakpoint
-- Least privilege (SECURITY.md): the bot keeps the new ticket fields; the dashboard edits the
-- two new settings (with history and undo, like the rest of the setup).
GRANT UPDATE (first_claimed_at, staff_messages, member_messages, held_at, hold_reason, held_by_name, reopen_count, rating, rating_comment, rated_at) ON public.tickets TO garrison_bot;--> statement-breakpoint
GRANT INSERT (ratings, reply_target_minutes), UPDATE (ratings, reply_target_minutes) ON public.ticket_settings TO garrison_web;--> statement-breakpoint
-- The AI assistant writes whole ticket setups as the bot (0090), so the bot may too.
GRANT INSERT (ratings, reply_target_minutes), UPDATE (ratings, reply_target_minutes) ON public.ticket_settings TO garrison_bot;
