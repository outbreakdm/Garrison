ALTER TYPE "public"."dashboard_action_kind" ADD VALUE 'staff_leave';--> statement-breakpoint
CREATE TABLE "platform_blocks" (
	"kind" text NOT NULL,
	"target_id" text NOT NULL,
	"reason" text NOT NULL,
	"set_by" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_blocks_kind_target_id_pk" PRIMARY KEY("kind","target_id"),
	CONSTRAINT "platform_blocks_kind" CHECK ("platform_blocks"."kind" IN ('guild', 'user')),
	CONSTRAINT "platform_blocks_id" CHECK ("platform_blocks"."target_id" ~ '^[0-9]{17,20}$'),
	CONSTRAINT "platform_blocks_sizes" CHECK (length("platform_blocks"."reason") BETWEEN 1 AND 300)
);
--> statement-breakpoint
ALTER TABLE "platform_blocks" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "platform_notice" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"message" text NOT NULL,
	"tone" text DEFAULT 'info' NOT NULL,
	"until" timestamp with time zone,
	"set_by" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_notice_one" CHECK ("platform_notice"."id" = 1),
	CONSTRAINT "platform_notice_tone" CHECK ("platform_notice"."tone" IN ('info', 'warn')),
	CONSTRAINT "platform_notice_sizes" CHECK (length("platform_notice"."message") BETWEEN 1 AND 300)
);
--> statement-breakpoint
ALTER TABLE "platform_notice" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "platform_switches" (
	"area" text NOT NULL,
	"guild_id" text DEFAULT '' NOT NULL,
	"reason" text NOT NULL,
	"set_by" text NOT NULL,
	"set_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_switches_area_guild_id_pk" PRIMARY KEY("area","guild_id"),
	CONSTRAINT "platform_switches_sizes" CHECK (length("platform_switches"."area") <= 40 AND length("platform_switches"."reason") <= 300)
);
--> statement-breakpoint
ALTER TABLE "platform_switches" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
-- Staff support tools S5 (2026-12-02, docs/ROADMAP.md): controls. Least privilege: everyone
-- who needs them reads them (the bot obeys switches and blocks; the dashboard shows the banner
-- to everyone and the rest on staff pages); only these functions write them, and each checks
-- the actor is staff. The area list lives in packages/db/src/staff.ts SWITCH_AREAS.
GRANT SELECT ON public.platform_switches TO garrison_bot, garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.platform_switches AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.platform_switches AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT ON public.platform_blocks TO garrison_bot, garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.platform_blocks AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.platform_blocks AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
GRANT SELECT ON public.platform_notice TO garrison_web;--> statement-breakpoint
CREATE POLICY "garrison_web_read" ON public.platform_notice AS PERMISSIVE FOR SELECT TO garrison_web USING (true);--> statement-breakpoint
-- The bot's alerts to staff read webhook health (S4) too.
GRANT SELECT ON public.webhook_health TO garrison_bot;--> statement-breakpoint
CREATE POLICY "garrison_bot_read" ON public.webhook_health AS PERMISSIVE FOR SELECT TO garrison_bot USING (true);--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.staff_set_switch(p_actor text, p_area text, p_guild text, p_paused boolean, p_why text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_actor) THEN
    RAISE EXCEPTION 'staff_set_switch: % is not staff', p_actor USING ERRCODE = '42501';
  END IF;
  IF p_area !~ '^[a-z]{1,40}$' OR NOT (coalesce(p_guild, '') = '' OR p_guild ~ '^[0-9]{17,20}$') THEN
    RAISE EXCEPTION 'staff_set_switch: bad area or server' USING ERRCODE = '22023';
  END IF;
  IF p_paused THEN
    IF coalesce(length(trim(p_why)), 0) = 0 THEN
      RAISE EXCEPTION 'staff_set_switch: say why' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.platform_switches AS t (area, guild_id, reason, set_by, set_at)
    VALUES (p_area, coalesce(p_guild, ''), left(trim(p_why), 300), p_actor, now())
    ON CONFLICT (area, guild_id) DO UPDATE
      SET reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at;
  ELSE
    DELETE FROM public.platform_switches t WHERE t.area = p_area AND t.guild_id = coalesce(p_guild, '');
  END IF;
END
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.staff_set_notice(p_actor text, p_message text, p_tone text, p_until timestamptz)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_actor) THEN
    RAISE EXCEPTION 'staff_set_notice: % is not staff', p_actor USING ERRCODE = '42501';
  END IF;
  IF coalesce(length(trim(p_message)), 0) = 0 THEN
    DELETE FROM public.platform_notice WHERE id = 1;
    RETURN;
  END IF;
  INSERT INTO public.platform_notice AS t (id, message, tone, until, set_by, set_at)
  VALUES (1, left(trim(p_message), 300), CASE WHEN p_tone = 'warn' THEN 'warn' ELSE 'info' END,
    p_until, p_actor, now())
  ON CONFLICT (id) DO UPDATE SET message = excluded.message, tone = excluded.tone,
    until = excluded.until, set_by = excluded.set_by, set_at = excluded.set_at;
END
$$;--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.staff_set_block(p_actor text, p_kind text, p_target text, p_blocked boolean, p_why text)
RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_actor) THEN
    RAISE EXCEPTION 'staff_set_block: % is not staff', p_actor USING ERRCODE = '42501';
  END IF;
  IF p_kind NOT IN ('guild', 'user') OR p_target !~ '^[0-9]{17,20}$' THEN
    RAISE EXCEPTION 'staff_set_block: bad kind or ID' USING ERRCODE = '22023';
  END IF;
  -- Staff can't block staff (or themselves) by mistake.
  IF p_kind = 'user' AND EXISTS (SELECT 1 FROM public.platform_staff s WHERE s.user_id = p_target) THEN
    RAISE EXCEPTION 'staff_set_block: that person is staff' USING ERRCODE = '22023';
  END IF;
  IF p_blocked THEN
    IF coalesce(length(trim(p_why)), 0) = 0 THEN
      RAISE EXCEPTION 'staff_set_block: say why' USING ERRCODE = '22023';
    END IF;
    INSERT INTO public.platform_blocks AS t (kind, target_id, reason, set_by, set_at)
    VALUES (p_kind, p_target, left(trim(p_why), 300), p_actor, now())
    ON CONFLICT (kind, target_id) DO UPDATE
      SET reason = excluded.reason, set_by = excluded.set_by, set_at = excluded.set_at;
  ELSE
    DELETE FROM public.platform_blocks t WHERE t.kind = p_kind AND t.target_id = p_target;
  END IF;
END
$$;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_set_switch(text, text, text, boolean, text) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_set_notice(text, text, text, timestamptz) FROM PUBLIC;--> statement-breakpoint
REVOKE ALL ON FUNCTION public.staff_set_block(text, text, text, boolean, text) FROM PUBLIC;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_set_switch(text, text, text, boolean, text) TO garrison_web;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_set_notice(text, text, text, timestamptz) TO garrison_web;--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.staff_set_block(text, text, text, boolean, text) TO garrison_web;--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_set_switch(text, text, text, boolean, text) FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_set_notice(text, text, text, timestamptz) FROM anon, authenticated';
    EXECUTE 'REVOKE ALL ON FUNCTION public.staff_set_block(text, text, text, boolean, text) FROM anon, authenticated';
  END IF;
END
$$;
