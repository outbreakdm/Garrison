# Security

Garrison holds moderation power over other people's communities. Every change follows the rules below.

## Reporting a vulnerability

Email the maintainer rather than opening a public issue. We'll confirm receipt within 72 hours.

## Principles

1. **Least privilege everywhere.** The bot's database role, its Discord permissions and CI each get only what they use.
2. **Two locks on data.** Tables are closed to Supabase's public API by grants _and_ by row-level security.
3. **History is tamper-evident.** The bot can create moderation cases and mark them undone, never edit or delete them.
4. **Check before acting.** Role hierarchy and Garrison's own permissions are verified before any Discord action, and every action is recorded.
5. **Reversible by default.** Destructive changes (lockdowns, timeouts, bans) save what they need to undo themselves.
6. **User text is data.** Anything a user typed goes through `safeText` (`apps/bot/src/lib/text.ts`) before it is shown, which escapes markdown, masked links ("[Free Nitro](evil)"), headings and mentions. Messages never ping by default (`allowedMentions: { parse: [] }`); the only exception pings an explicit list of user IDs. User text is never interpolated into SQL (Drizzle parameterises every query), and channel names built from it are reduced to plain letters and numbers.
7. **Secrets stay out of git and logs.** `.env` is ignored; the logger redacts tokens, passwords and connection strings.

## Database

| Role                    | Used by                                    | Can do                                                                                                                                    |
| ----------------------- | ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `postgres`              | Migrations only (`DATABASE_MIGRATION_URL`) | Everything                                                                                                                                |
| `garrison_bot`          | The bot at runtime (`DATABASE_URL`)        | Exactly the grants in `0002_security.sql`. No `DELETE` anywhere. Case updates are limited to `revoked_at` / `revoked_by_id`               |
| `garrison_web`          | The dashboard (`WEB_DATABASE_URL`)         | `SELECT` on module tables, nothing else. Creates sessions and can only mark them seen or revoked. Can't write a single row of module data |
| `anon`, `authenticated` | Supabase Data API                          | Nothing: no grants, and no RLS policy matches them                                                                                        |

### Enabling the bot and dashboard roles

`garrison_bot` is created without a login so no password lives in the repo. In the Supabase SQL editor, run this once, with a long random password from your password manager:

```sql
ALTER ROLE garrison_bot WITH LOGIN PASSWORD '<generated password>';
ALTER ROLE garrison_web WITH LOGIN PASSWORD '<a different generated password>';
```

Use `garrison_web.<project-ref>` in `WEB_DATABASE_URL`.

Then set `DATABASE_URL` to the pooled connection string with user `garrison_bot.<project-ref>` and that password. Keep the `postgres` string only in `DATABASE_MIGRATION_URL`, and only where migrations run.

### Checklist for a new table

- [ ] `.enableRLS()` on the Drizzle table (Supabase's `ensure_rls` trigger is a backstop, not the plan).
- [ ] In the same migration: the narrowest `GRANT`s `garrison_bot` needs (column-level `UPDATE` where possible), and a `garrison_bot_access` policy.
- [ ] No grants to `anon` / `authenticated` unless the dashboard deliberately exposes it, with policies written for that.
- [ ] A test in `packages/db/src/security.test.ts` that runs the new queries as `garrison_bot`.
- [ ] Run Supabase's security advisor after applying.

### Checklist for a new command or button

- [ ] `setDefaultMemberPermissions` set to the narrowest permission, and the command is guild-only.
- [ ] Buttons re-check the clicker's permission. Never trust that only moderators can see a message.
- [ ] Check Garrison's own permissions and role position before acting, and say how to fix them.
- [ ] Record the action (case, lockdown row or log) and post it to the log channel.
- [ ] Prefer ephemeral replies for moderator-only information.
- [ ] Run every piece of user-typed text through `safeText` before showing it.
- [ ] Commands open to everyone (`guildCommand(..., null)`) need a spam limit, like Rally's one open group per person.

## Dashboard

- **Sign-in:** Discord OAuth2 authorization code flow with PKCE (S256) and a random `state` compared in constant time. Scopes are `identify guilds` only.
- **No Discord tokens kept.** The access token is used for two reads at login and then revoked at Discord.
- **Sessions:** a 256-bit random token in a `__Host-` cookie (`HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`). Only its SHA-256 is stored, so a database leak can't be replayed. Sessions last 7 days and are revoked server-side on sign-out.
- **Authorization on every request.** Each server page calls `requireGuildAccess`, which checks the session, the server ID's shape, that Garrison is in the server, and the user's **live** role there via the bot token (cached 30 s, fails closed): **manager** with Manage Server or as owner, else the **viewer** or **editor** level a manager gave them or one of the roles they hold right now. Failures are 404s, so the dashboard never confirms which servers exist. Auth is never left to the proxy or a layout alone.
- **Shared access (viewer, editor).** Managers list people or roles in `dashboard_access` (one list per server, changed only through `applySettingsChange`, so every grant is in Settings history; a database check caps it at 25). `checkGuildAccess` takes the level an action needs and **defaults to editor**, so an action that forgets to say still refuses viewers; reads (CSV downloads, transcripts) ask for viewer; the plan and billing, the access list and deciding appeals ask for manager. Requests that act on members or the server's structure through the bot (`MANAGER_REQUEST_KINDS`: moderation, purge, lockdown, quarantine, undoing cases or builds, backups, templates, applying an AI build, seasons) need a manager on the dashboard **and** again in the bot, which re-checks every request: owner or Manage Server for anything, editor access (read live from `dashboard_access` against the member's current roles) for the rest. Undo refuses a change to access from anyone but a manager. Grants name a member who's in the server now or one of its own roles (never @everyone or a bot's role); leaving or losing the role ends access within 30 s. The AI assistant never reads the list. Editors can change which roles Garrison hands out (role menus, roles on join, rewards), still never roles with admin or moderation powers, so give Editor to people you'd trust with that. The page disables what someone can't do (`AccessGuard`), but the server is what refuses it.
- **Member pages** (`/play/[guildId]`): anyone who is in the server now (asked of Discord live, like every other check) gets a space of their own: groups and raids, their level and rank card ("You", shown while Leveling is on and the owner hasn't turned it off), and their own cases ("Your record", off until a manager turns it on). Members see only themselves and what's open to everyone; never settings, logs, other people's cases or tickets. The one thing they change is their own rank card details: the Server Action writes the session's own user only (never an ID from the form), only the fields the server's card asks for, cut to the card's limits, after checking membership and that the page is on. "Your record" leaves out who acted. Which pages show is a settings module (`members`, migration 0065) with history and undo; only a manager may change or undo it, and only the dashboard can read it (the bot has no grant).
- **Server stats** delete only channels Garrison made itself. Which channel shows each counter, and whether Garrison made it, is the bot's own record (`stat_channels`, migration 0066): the bot alone can write it and the dashboard only reads it, so no form value can point the bot at a channel to delete. A channel the owner picked is renamed but never deleted. The counters are a settings module (`stats`) with history and undo; the dashboard re-checks that every channel, category and role belongs to the server.
- **Automod patterns** (regular expressions) are run by Discord's own AutoMod, never by Garrison, so a hostile pattern can't stall the bot. The bot creates, edits and deletes only the one rule it made, by the ID in its own record (`automod_rules`, migration 0067: the bot writes it, the dashboard reads it). Only the dashboard can change the patterns (the bot role may insert the row with its defaults, never update them), and every change is in Settings history.
- **Verification answers** are personal: they go only to the staff channel the manager picks, are listed only on the Security page, and are deleted after 30 days. The bot alone writes them (`verify_answers`, migration 0068); the dashboard reads them and asks the bot to decide through a manager-only request (`verify_decide`, re-checked by the bot). The card's Approve and Deny work only for Manage Roles or the server's staff roles, and only one decision lands. Answers are quoted as plain text on the card, never as mentions.
- **Updating a posted message** from Messages edits only a message Garrison posted from the message builder in that server: the link's server must match, the message must be in `message_sends` for that server, and the bot checks it wrote the message before editing. A thread picked by link must belong to the server (asked of Discord) and be public; private threads are left out.
- **Invite labels** can give a role to everyone who joins with an invite, so that role can never be managed or carry admin or moderation powers (checked on save and again by the bot, which also never gives a role above its own). A pasted invite is tracked only if Discord says it opens this server. Labels are a settings module (`invites`, migration 0069) with history and undo; the bot only reads them.
- **Shared Insights** (`/share/insights/<token>`) is the one page that needs no sign-in. A manager makes the link (a 256-bit random token, base64url); it shows counts and charts only (no member or inviter names, no links into the dashboard), is never indexed, and stops working the moment it's replaced or stopped. The token is stored (`insights_shares`, migration 0070, dashboard-only grants; the bot has none) so managers can copy it again. Only those pages may be framed (`frame-ancestors https:`, no `X-Frame-Options`), and the page refuses to draw inside a frame (Sec-Fetch-Dest: iframe) unless the manager allowed embedding; every other page still sends `DENY` and `frame-ancestors 'none'`.
- **Economy money** moves only through the bot (`wallets`, `economy_ledger`, `economy_purchases`, migration 0071: the bot writes, the dashboard reads). Every change is one transaction with the member's wallet row locked (two wallets in a fixed order for /pay), the database refuses a balance below zero, the last of a limited item is sold under a per-item lock, and a refund or a staff decision lands once. Staff give and take need a reason and Manage Server (from the dashboard, a manager's request the bot re-checks). Members buy from their Wallet only with their own coins (the session's user, never an ID from the form), and a shop role can never be managed, carry admin or moderation powers, or sit above Garrison's role. No gambling and no real money.
- **"Build me a…" from the landing page** is a GET to `/build`. Sign-in still carries only a bare path (`safeNext`), so the text waits in a 30-minute `__Host-` HttpOnly cookie, base64url, cleaned (control characters and runs of space folded) and cut to 300 characters on every read. Picking a server moves it into that server's AI assistant as `?prompt=`, where it only fills in the box: nothing is sent until the person sends it, and the page's own access check applies. `/build?to=` takes only a snowflake. The public site's `form-action` lists the dashboard host for this form.
- **CSRF:** sign-out is POST-only and checks `Origin`. Settings use Server Actions, which are POST-only and which Next.js rejects when `Origin` doesn't match `Host`. Cookies are `SameSite=Lax`.
- **Server Actions are public endpoints.** Each one calls `checkGuildAccess` for the server named in the form, because that value comes from the browser; a page-level check doesn't cover them. Only expected form keys are read (`pick`), values are validated with the slash-command ranges, and channel IDs must be text channels the bot sees in that server.
- **Settings history:** every dashboard change is recorded field by field (before, after, who) in an append-only table. Undo writes a new row and only applies if nothing changed since. Anti-nuke and the trusted list can't be changed from the dashboard at all: they're absent from the code whitelist _and_ from the database grants. The same holds for XP, level rewards and Ledger events. The escalation ladder is saved as one value with its own history and undo; the dashboard can add steps and switch them off but never delete a rule, the form only accepts the windows and timeout lengths it offers, and database checks bound every rule (timeouts at most 28 days, as Discord allows). Ledger retention is held to 7..365 days by a database check, so neither the dashboard nor a compromised bot can shorten it to wipe recent history (`ledger_prune()` clamps to the same range as well).
- **End-to-end checks** in `apps/web/e2e` attack these paths against a real Postgres: forged server IDs, smuggled fields, foreign channels, out-of-range values and cross-origin replay.
- **Search** is scoped to the server in the URL after the same access check as every page, uses parameterised queries, escapes `%`, `_` and `\` before `ILIKE`, and cuts queries at 64 characters. It's a GET form, so it needs no script beyond the ⌘K shortcut.
- **Dashboard controls.** Settings the dashboard writes directly (with history and undo) are limited by column grants: Gatehouse anti-raid, staff roles and verification; level rewards; and so on. Actions in Discord (lock/lift, restore a quarantine, undo a case or build, cancel a raid, close a group, post the Verify button, run a health check) go through the outbox below, and the bot re-checks the requester: undoing a ban needs Ban Members, restoring a quarantine needs the owner or a trusted user, exactly as in Discord.
- **Anti-nuke stays owner-only.** The dashboard role still has no grant on any anti-nuke column. The owner's changes are queued as a request; the bot applies them only after confirming with Discord that the requester owns the server. Reward and verified roles can never carry admin or moderation permissions, checked on the dashboard and again by the bot when it grants them.
- **Dashboard actions go through an outbox.** Rally requests (create a raid, move a benched player, call for signups) are rows in `dashboard_actions`; only the bot acts in Discord. `garrison_web` can insert and read, and its insert policy forces a new row to be pending with no outcome. `garrison_bot` can read and record outcomes, never add or change a request. The bot parses each payload again, re-checks that the requester still has Manage Server, that every channel and raid belongs to that server, and that the requester can post in the channel. Each request runs at most once (claimed with `FOR UPDATE SKIP LOCKED`), is dropped after 10 minutes rather than done late, and its outcome is a message Garrison writes, never a raw error. Limits: 10 waiting per server, 5 a minute per member, one call for signups per raid per hour, and calls never ping.
- **Rally templates are plain text.** One checker (`checkTemplates`, shared by the bot and dashboard) refuses mentions, links, markdown and `@ < > #` in wording, bounds every field, and caps the list (3 free, 25 Pro; a database check also caps it at 25). The bot re-checks stored templates before using them and escapes wording again when it sends it. Template channels and notify roles must belong to the server. Role notifications mention only that role (`allowedMentions.roles`), at most once per template every 15 minutes, and only if the role is mentionable or Garrison has Mention Everyone. Dashboard errors come back in a 20-second httpOnly cookie, never in the URL.
- **Plans** live in `guild_plans`, which the bot and dashboard can read but not write; no row means free. The plan is applied when templates are used, not only when they're saved.
- **Seasons reset XP only through the outbox.** The dashboard still has no write grant on `member_xp`; ending a season is a `season_start` request the bot runs after re-checking Manage Server and Pro, in one transaction that saves the standings first.
- **Level imports write XP only through the outbox.** The dashboard may insert a preview draft (`rank_import_drafts`) and fetch MEE6 only at `https://mee6.xyz/api/plugins/levels/leaderboard/<this server>`. Applying or undoing is a manager-only request (`ranks_import`, `ranks_import_undo`) the bot runs after re-checking Administrator.
- **Server templates belong to the member who saved them.** The dashboard lists only the signed-in member's templates, without the layout (column grants), and can delete only theirs. Applying is a `template_apply` request: the bot re-checks that the requester owns the target server and the template, creates only missing roles and channels, and masks permissions to what Garrison holds.
- **Open redirects:** `?next=` accepts only same-site paths.
- **Player page and calendar feed.** `/play/<server>` is for any member (checked live with Discord, 404 otherwise); it can only queue joining or leaving a group or raid for the signed-in member, and the bot acts on the requester alone, re-checking the group or raid. The ICS feed is unauthenticated by design: a 192-bit secret in the link, compared in constant time, that staff can replace or turn off. It holds raid names, times and notes, never who signed up.
- **Headers:** a per-request nonce CSP (`script-src 'nonce-…' 'strict-dynamic'`, no `unsafe-inline`, `frame-ancestors 'none'`), HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: same-origin`, COOP, a locked-down Permissions-Policy, and no `X-Powered-By`. Fonts are self-hosted, so nothing loads from third parties.
- Secret-holding modules import `server-only`, so they can't reach the browser bundle. User text is rendered by React, which escapes it.

## Barracks (linked accounts)

- **Consent per server:** a member's links appear in a server's roster only after they share with it, and they can stop at any time. The dashboard cannot share on a member's behalf (no `INSERT` on `roster_shares` for `garrison_web`).
- **Least data:** Discord Connections are imported only from a separate sign-in that asks for `identify connections`, and only verified, non-revoked game accounts are kept. Battle.net imports character name, realm, level, class and faction. Tokens are used once and never stored.
- **Honest labels:** links proven by Discord or Battle.net are "verified"; OSRS links are "claimed".
- Members can only remove their own links: every dashboard action is scoped to the signed-in user's ID, and the end-to-end check tries to remove someone else's.
- External APIs are called politely: OSRS hiscores at most one request every 1.5 s, refreshed in small batches. Stream alerts check Twitch every 2 minutes and YouTube every 5, one request per watched channel, with timeouts.
- The bot fetches images only from Discord's CDN (rank card backgrounds and avatars), capped at 4 MB and 5 s, with redirects refused. Alert thumbnails are links Discord fetches itself.
- Twitch app credentials (`TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET`) are optional bot secrets, used only for Twitch's client-credentials token.

## Quartermaster (AI)

- **The model proposes; Garrison decides.** Claude returns a structured plan (`output_config.format` with a Zod schema), and `validatePlan` then enforces every rule itself: known kinds only, refs that point backwards, existing IDs that really exist, cleaned names, numeric limits, Discord's channel and role caps. One problem rejects the whole plan.
- **Capabilities are fixed in code, not the prompt:** create category, text channel, voice channel, role, and put categories, one category's channels or roles in a new order. No edits, renames or deletes. Roles are created with `permissions: []`; channel access comes only from an allowlist (view, send, read history, connect, speak).
- **Orders only swap places.** The listed items trade the places they hold now; nothing else moves. Roles with staff powers (admin, manage server, roles, channels or messages, kick, ban, timeout and the like), app-managed roles and roles at or above Garrison's never move, and no role may pass one, so staff keep outranking everyone they moderate. `validatePlan` refuses such an order and the bot checks again against Discord's live role list before moving anything. Undo puts the previous order back.
- **Prompt injection:** server names reach the model inside `<server_snapshot>` and are described as data. Even if a name steers the model, its output still has to pass validation and a human review.
- **Human in the loop:** only the requester can Apply, and Manage Server is re-checked on every click. Plans expire after 15 minutes and are claimed before running, so a double click applies once.
- **Reversible:** each created object is recorded the moment it exists; Undo deletes only those IDs.
- **Cost and abuse:** daily credits per server (3 Free, 15 Pro), 10 attempts an hour including failures, a global daily spend cap (`QM_DAILY_BUDGET_USD`), 500-character requests, `max_tokens` 4000. A credit is reserved under a per-server lock before the call and its real cost recorded after, so concurrent requests can't overspend. `ai_usage` is written only by the bot; the dashboard can only read it. The API key is server-side only; the model's answers and errors are never echoed raw.
- **Refusals:** server-side fallback (`fallbacks: "default"`) retries a declined request on another model inside the same call; a final refusal is reported plainly.

## Metrics and the status page

- **Counts, never content:** message counts per server per day, last-posted times per member, hourly command timings and a heartbeat. Metrics never hold message text.
- The bot can insert and update only the count and timing columns; the dashboard can only read them; `anon` and `authenticated` have no grants. `bot_status` is held to one row by a check constraint.
- `/status` is public and shows only Garrison-wide numbers (heartbeat, uptime, p95 across all servers), never per-server data. If the database can't be reached, it says so instead of showing an error.
- The theme cookie holds only `dark` or `light`. It's set by a Server Action that redirects only to local paths.

## Discord

- Intents: `Guilds`, `Guild Moderation`, `Guild Voice States`, `Guild Messages`, `Guild Message Reactions`, `Server Members` and `Message Content`. Ranks still counts messages by author and time only. The starboard reposts a message's text in Discord but stores only its IDs and star count.
- **Message text is stored only in ticket transcripts and, if a server turns it on, in Ledger events** for deleted and edited messages (off by default, capped at 1,500 characters, removed with the event at retention). Transcripts hold messages written inside an open ticket's channel. A transcript lives as long as its ticket: 30 days after closing on Free, 365 on Pro, fixed at closing. Then the ticket, transcript and staff notes are deleted together. The bot may delete a ticket only once it has expired (RLS); the dashboard can only read tickets and transcripts, and can only add notes.
- Ledger stores who did what and when; message text only as above. Partials are enabled only so leave and delete events arrive for uncached members and messages.
- **AI moderation (Pro, off by default):** when a server turns it on and the bot has `OPENAI_API_KEY`, each message's text is sent to OpenAI's moderation endpoint to be scored. Garrison doesn't keep the text or the scores; OpenAI's API doesn't use API data for training by default. Capped at 60 checks per server per minute.
- Transcript text is shown on the dashboard as plain text (never HTML or markdown), and attachment links are shown only when they point at Discord's CDN.
- Level rewards can never carry moderation or admin permissions. The check runs when a reward is set and again at every grant.
- Anti-nuke trusts only the owner, Garrison itself and the owner's trusted list. Changing anti-nuke settings and restoring a quarantine are owner/trusted-only, checked in code on every command and click. At the database level `garrison_bot` can update settings; the owner check lives in the bot.
- Actions taken through Garrison are attributed to the moderator who ran them, not to Garrison, so Garrison can't be used to launder a mass ban.
- Invite permissions are listed in the README; never request Administrator.
- Reset the bot token in the Developer Portal immediately if it is ever exposed. Discord also auto-revokes tokens found in public GitHub repositories.

## Deployment

- The bot and dashboard **refuse to start** if their database login is a superuser, bypasses row-level security, or isn't their own role (`garrison_bot` / `garrison_web`).
- Images run as the unprivileged `node` user on a read-only filesystem, with all Linux capabilities dropped and `no-new-privileges` (see `docker-compose.yml`). Only Caddy publishes ports; the bot has none.
- Each container gets only the variables it needs. The `postgres` migration string never goes to a server: migrations run from a trusted machine.
- `.env` is excluded from images (`.dockerignore`). A proxy CA, if needed at build time, is a BuildKit secret and never stored in a layer.
- Health endpoints (`/healthz`) return only "ok" or "starting".
- **On Cloudflare**, the dashboard Worker runs with `global_fetch_strictly_public`, so its `fetch()` can't reach private or internal addresses. It reaches Postgres only through Hyperdrive, checks once per isolate that the login is `garrison_web`, and opens a fresh client per request. Secrets are Worker secrets, never in `wrangler.jsonc`.
- The bot's Container has no public route: its Worker answers 404 to everything, and the health check is called only by the Worker's own cron. One Durable Object owns the container, with `max_instances: 1`.

## CI and dependencies

- CI runs with `contents: read`, no secrets, and does not persist checkout credentials.
- `pnpm audit --prod --audit-level high` fails the build on known high or critical vulnerabilities.
- Dependabot opens weekly update PRs for npm packages and GitHub Actions.
- `pnpm` only runs install scripts for allow-listed packages (`onlyBuiltDependencies` in `pnpm-workspace.yaml`).
