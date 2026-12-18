CREATE TABLE "referral_events" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"ref" text NOT NULL,
	"kind" text NOT NULL,
	"at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "referral_events_kind" CHECK ("referral_events"."kind" IN ('visit', 'add')),
	CONSTRAINT "referral_events_ref" CHECK ("referral_events"."ref" ~ '^[a-z0-9][a-z0-9-]{0,39}$')
);
--> statement-breakpoint
ALTER TABLE "referral_events" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "referral_events_kind_at" ON "referral_events" USING btree ("kind","at");--> statement-breakpoint
-- Marketing links (2026-12-17): the dashboard records ?ref= visits and Add to Discord clicks and
-- reads them on the staff page. Insert and read only; the bot never touches it.
GRANT SELECT, INSERT ON public.referral_events TO garrison_web;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.referral_events_id_seq TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.referral_events AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.referral_events AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);
