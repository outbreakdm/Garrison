ALTER TYPE "public"."dashboard_action_kind" ADD VALUE 'staff_health';--> statement-breakpoint
CREATE TABLE "staff_audit" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"staff_id" text NOT NULL,
	"staff_name" text NOT NULL,
	"action" text NOT NULL,
	"target_kind" text NOT NULL,
	"target_id" text,
	"detail" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "staff_audit_kind" CHECK ("staff_audit"."target_kind" IN ('guild', 'user', 'error', 'page')),
	CONSTRAINT "staff_audit_sizes" CHECK (length("staff_audit"."action") <= 40 AND length("staff_audit"."staff_name") <= 100 AND coalesce(length("staff_audit"."target_id"), 0) <= 64 AND coalesce(length("staff_audit"."detail"), 0) <= 1000)
);
--> statement-breakpoint
ALTER TABLE "staff_audit" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "staff_audit_time" ON "staff_audit" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "staff_audit_target" ON "staff_audit" USING btree ("target_kind","target_id","created_at");--> statement-breakpoint
-- Staff support tools S2 (2026-12-02, docs/ROADMAP.md). The staff audit: the dashboard adds a
-- row for every staff page view and action and reads them back on the staff pages; nobody
-- edits or removes one (operations_prune drops them after a year).
GRANT SELECT, INSERT ON public.staff_audit TO garrison_web;--> statement-breakpoint
GRANT USAGE ON SEQUENCE public.staff_audit_id_seq TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.staff_audit AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_insert" ON public.staff_audit AS PERMISSIVE FOR INSERT TO garrison_web WITH CHECK (true);--> statement-breakpoint
-- The bot runs a staff request (kind staff_*) only when its requester is staff, so it reads
-- the staff list (the dashboard already can).
GRANT SELECT ON public.platform_staff TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.platform_staff AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
-- Staff cancel a dashboard request stuck waiting or running. Only staff, only those two states.
CREATE OR REPLACE FUNCTION public.staff_cancel_action(actor text, action uuid)
RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = actor) THEN
    RAISE EXCEPTION 'staff_cancel_action: % is not staff', actor USING ERRCODE = '42501';
  END IF;
  UPDATE public.dashboard_actions
    SET status = 'failed', message = 'Cancelled by Garrison staff.', processed_at = now()
    WHERE id = action AND status IN ('pending', 'running');
  RETURN FOUND;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_cancel_action(text, uuid) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_cancel_action(text, uuid) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_cancel_action(text, uuid) FROM anon, authenticated';
  END IF;
END
$$;--> statement-breakpoint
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
  DELETE FROM public.staff_audit WHERE created_at < now() - interval '365 days';
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  RETURN removed;
END
$$;
