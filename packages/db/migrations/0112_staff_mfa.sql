ALTER TABLE "web_sessions" ADD COLUMN "mfa" boolean DEFAULT false NOT NULL;--> statement-breakpoint
-- Staff pages require two-factor authentication on the Discord account (2026-12-03,
-- docs/ROADMAP.md, staff tools security). The dashboard records Discord's mfa_enabled at
-- sign-in; sessions from before this read false, so staff sign in once more after it ships.
-- The dashboard's table-wide INSERT and SELECT on web_sessions cover the new column.
