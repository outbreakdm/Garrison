-- Pricing, 2026-12-28: Agency is Pro on up to 15 servers, and supply packs are Starter,
-- Builder and Alliance. Paid Agency plans that still have the old 5 seats get 15; complimentary
-- plans keep the seat count staff gave them. Packs already bought stay as they are. The webhook
-- still grants a paid small or large session (sizes sold before this change) so a checkout
-- that started on the old packs is not dropped.
ALTER TABLE public.plan_bundles ALTER COLUMN seats SET DEFAULT 15;--> statement-breakpoint
UPDATE public.plan_bundles SET seats = 15, updated_at = now()
WHERE source = 'stripe' AND seats = 5;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.billing_grant_supplies(
  session text, guild text, pack_name text, supply_count integer, amount integer,
  payment_intent text, buyer text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF session IS NULL OR guild !~ '^[0-9]{17,20}$' OR amount IS NULL OR amount <= 0
    OR NOT (
      (pack_name = 'starter' AND supply_count = 1500)
      OR (pack_name = 'builder' AND supply_count = 5000)
      OR (pack_name = 'alliance' AND supply_count = 11000)
      OR (pack_name = 'small' AND supply_count IN (800, 1000))
      OR (pack_name = 'large' AND supply_count IN (4000, 5000))
    ) THEN
    RETURN 'ignored';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.guilds g WHERE g.id = guild) THEN
    RETURN 'ignored';
  END IF;
  INSERT INTO public.supply_grants (guild_id, pack, supplies, amount_cents, bought_by,
    stripe_session_id, stripe_payment_intent, expires_at)
  VALUES (guild, pack_name, supply_count, amount, left(buyer, 20), left(session, 255),
    left(payment_intent, 255), now() + interval '365 days')
  ON CONFLICT (stripe_session_id) DO NOTHING;
  RETURN CASE WHEN FOUND THEN 'granted' ELSE 'duplicate' END;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.billing_grant_supplies(text, text, text, integer, integer, text, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.billing_grant_supplies(text, text, text, integer, integer, text, text) TO garrison_billing;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.billing_grant_supplies(text, text, text, integer, integer, text, text) FROM anon, authenticated';
  END IF;
END
$$;
