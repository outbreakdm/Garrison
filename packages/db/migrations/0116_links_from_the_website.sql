-- Sharing game accounts from the Account page (2026-12-26). Until now only /link in Discord could
-- turn sharing on. The website still can't write roster_shares at large: it shows one person's
-- accounts in one server Garrison is in, through this function, after asking Discord whether
-- they're a member (apps/web account/actions.ts).
CREATE OR REPLACE FUNCTION public.account_share_links(p_guild text, p_user text, p_username text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF p_user IS NULL OR p_user = '' THEN
    RETURN false;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.guilds WHERE id = p_guild AND left_at IS NULL) THEN
    RETURN false;
  END IF;
  INSERT INTO public.roster_shares (guild_id, user_id, username)
    VALUES (p_guild, p_user, coalesce(p_username, ''))
    ON CONFLICT (guild_id, user_id) DO UPDATE
      SET username = excluded.username,
          -- Already on: keep the date, so workflows don't count it as newly shared.
          shared_at = CASE WHEN roster_shares.removed_at IS NULL THEN roster_shares.shared_at ELSE now() END,
          removed_at = NULL;
  RETURN true;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.account_share_links(text, text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.account_share_links(text, text, text) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.account_share_links(text, text, text) FROM anon, authenticated';
  END IF;
END
$$;
