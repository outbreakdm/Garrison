-- Your account keeps its promises (2026-12-26): "Erase your data" deletes linked game accounts
-- outright (a WoW or RuneScape account ID is the character's name, so wiping the display name
-- wasn't enough), vote reminders can be turned off on the website, and sign-ins that ended are
-- deleted instead of kept: the Privacy Policy says 7 days, or until you sign out.
-- The website still can't delete links at large: only one person's, through this function.
CREATE OR REPLACE FUNCTION public.account_erase_links(p_user text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE n integer;
BEGIN
  IF p_user IS NULL OR p_user = '' THEN
    RETURN 0;
  END IF;
  DELETE FROM public.linked_accounts WHERE user_id = p_user;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.account_erase_links(text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.account_erase_links(text) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.account_erase_links(text) FROM anon, authenticated';
  END IF;
END
$$;--> statement-breakpoint
GRANT UPDATE (remind, updated_at) ON public.voters TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_update" ON public.voters AS PERMISSIVE FOR UPDATE TO garrison_web USING (true) WITH CHECK (true);--> statement-breakpoint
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
  DELETE FROM public.web_sessions WHERE expires_at < now() OR revoked_at IS NOT NULL;
  GET DIAGNOSTICS n = ROW_COUNT; removed := removed + n;
  RETURN removed;
END
$$;
