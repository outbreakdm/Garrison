# Garrison

**Guard the gate. Rally the squad.**

Garrison is an all-in-one Discord bot for gaming communities: moderation, security, LFG and raid signups in one fast bot.

**Need help?** Join the [Garrison support server](https://discord.gg/q3F9qkHS4U).

## Repository layout

```
apps/
  bot/          discord.js bot (slash commands, events)
  web/          Next.js dashboard (Discord login, read-only server views)
packages/
  brand/        design tokens (CSS + TS), embed colors, module names
  db/           Drizzle schema, SQL migrations and queries for Supabase Postgres
```

## Modules

| Module        | Plain label       | Status    | Commands                                                                    |
| ------------- | ----------------- | --------- | --------------------------------------------------------------------------- |
| Watch         | Moderation        | **Built** | `/warn` `/timeout` `/kick` `/ban` `/purge` `/case` `/history` `/moderation` |
| Gatehouse     | Security          | **Built** | `/lockdown` `/verify` `/security`                                           |
| Ledger        | Logs              | **Built** | `/logs`                                                                     |
| Rally         | Looking for group | **Built** | `/lfg`                                                                      |
| Ops           | Events            | **Built** | `/raid` `/tournament` `/scrim`                                              |
| Barracks      | Members           | **Built** | `/link` `/roster`                                                           |
| Ranks         | Leveling          | **Built** | `/rank` `/leaderboard`                                                      |
| Insignia      | Role menus        | **Built** | (dashboard)                                                                 |
| Herald        | Welcome           | **Built** | (dashboard)                                                                 |
| Dispatch      | Messages          | **Built** | (dashboard)                                                                 |
| Parley        | Tickets           | **Built** | `/ticket`                                                                   |
| Beacon        | Alerts            | **Built** | (dashboard)                                                                 |
| Spoils        | Giveaways         | **Built** | `/giveaway`                                                                 |
| Honors        | Starboard         | **Built** | (dashboard)                                                                 |
| Quartermaster | AI assistant      | **Built** | `/qm`                                                                       |

### Watch

- Every action creates a numbered **case** (per server, never reused). Embeds carry `Watch · case #N`.
- **Undo** on every confirmation: revokes a warning, lifts a timeout, or unbans. Kicks and purges can't be reversed.
- **Escalation rules**: new servers start with _3 warnings in 24 h → 1 h timeout_. Change the ladder on the dashboard's Watch page. Rules fire once, as the count reaches the threshold. Undone warnings stop counting.
- **Role checks before acting**, with errors that name the fix ("Drag Garrison above it in Server Settings → Roles").
- Members get a neutral DM with the reason and how to appeal (`/moderation dm_members` and `appeal_text`).
- `/moderation log_channel:#mod-log` posts every case to a channel.

- **Automod** (Watch → Automod on the dashboard): blocked words and phrases (whole words, any case, through zero-width tricks; 25 on Free, 250 on Pro), invites to other servers, too many mentions, and message spam. A hit removes the message, then does nothing more, warns (which counts toward the ladder) or times out; at most one case per member every 30 s. Staff with Manage Messages, exempt roles and exempt channels are never checked.
- **AI moderation (Pro):** OpenAI's free moderation model (`omni-moderation-latest`) scores each message for the categories the server picks, at its strictness. Needs `OPENAI_API_KEY` on the bot; capped at 60 checks per server per minute. Self-harm is never punished: Garrison only alerts the staff in the Watch log so someone can check on the person.
- **Staff notes:** `/note add` and `/note list`, and the Notes section on a member's dashboard page. Members never see them; removed notes are kept, marked removed.
- **Appeals:** with _Take appeals on a page of their own_ on (Watch settings), anyone with an active case can appeal at `/appeal/<server ID>` after signing in with Discord: one open appeal at a time, a week's wait after a denial. Appeals queue on the Watch page; staff accept (optionally undoing the case) or deny, with a reply the member reads on the appeal page. With the appeal text blank, moderation DMs link to the page.
- **Temporary bans:** `/ban length:` (1 hour to 90 days) or the dashboard's ban form. The minute sweep lifts them when their time is up, marks the case undone by Garrison and says so in the log.
### Gatehouse

- **Anti-raid**: watches the join rate. By default, 10 joins in 30 s is a raid. Garrison then locks the server, pauses invites and lifts the lockdown after 15 min, or only alerts if you set `raid_response:Alert only`. One raid gives one alert.
- **`/lockdown start|end|status`**: denies posting, threads, reactions and polls to @everyone in every channel it can see, while staff roles (`/security staff_role_add`) keep talking. Every overwrite it changes is saved first, so `/lockdown end` restores each channel exactly as it was. Private channels are left alone.
- **New-account flags**: joins from accounts under 7 days old get an alert ("Flagged a 2-day-old account on join").
- **`/verify setup`**: posts a Verify button that gives a role, with an optional minimum account age.
- **Anti-nuke**: watches the audit log. One actor making 3 channel or role deletions, or 5 bans and kicks, within 60 s is quarantined: Garrison removes every role it can, saves the list, and posts an alert with a **Restore roles** button only the owner or a trusted user can use. Rogue bots are kicked. Giving @everyone a dangerous permission (Administrator, Manage Server, Ban Members…) is reverted on the spot. Bans and kicks made through Garrison's own `/ban` and `/kick` count against the moderator who ran them.
- Anti-nuke settings and the trusted list (`/security anti_nuke`, `trusted_add`…) are **owner-only**, so a compromised admin can't switch it off first. Keep Garrison's role at the top of the role list, or it can't strip roles above it.
- Alerts go to `/security alert_channel`, or to the Watch log channel if none is set.

- **Backups:** _Back up now_ on the Gatehouse page snapshots roles, categories, channels and their permission overwrites. **Restore** (server owner only) recreates only what's missing, never deletes or edits what's there, moves overwrites onto recreated roles, grants only permissions Garrison holds, and remembers what it recreated so running it twice adds nothing. Free keeps 1 backup; Pro keeps 30 and can back up weekly by itself.
- **Alt-account warnings:** when someone joins with the same name as a member banned here in the last 90 days (ignoring case, symbols and trailing numbers), or a very similar name plus a young account or no avatar, the alert channel gets a warning naming the ban's case. Nothing is done to the member.
- **Website verification:** with _Verify on the website_ on, the Verify button links to `/verify/<server ID>`: the member signs in with Discord (which a bot can't), passes a Cloudflare Turnstile captcha when the host has `TURNSTILE_SITE_KEY` and `TURNSTILE_SECRET`, and Garrison gives the role through a request, checking the account age again.
### Rally

- **`/lfg create`** posts a card anyone can join: numbered slots (`size:5`) or roles (`roles:Tank 1, Healer 1, DPS 3`), a start time (`starts:10m`) and a note (`note:rank Gold+`). Buttons: **Join as …**, **Leave**, **Close group**. The card shows Open, 1 left or Full.
- When the squad fills, Garrison opens a voice channel only the squad can join, and pings just those members: "Squad's full. Voice is open." Empty squad channels are removed after 5 min. Garrison only deletes channels it recorded creating.
- One open group per person per server. Groups close 3 h after they start, or when the host leaves.
- **Manage** (the host, or anyone with Manage Messages) opens the host's controls: **Remove someone** (they lose the squad's voice channel too), **Hand the group to** a member (who doesn't host another open group), **Lock** so nobody new can join (members can still switch role) and **Ping the group** (members only, once every 10 minutes).
- **Weekly groups:** `/lfg create repeat_weekly:True` posts the group again a week later at the same local time (the server's raid time zone) once it has run, with the host back in their seat. Closing it early still keeps next week's; `/lfg close stop_repeating:True` ends the series. Run `pnpm commands:deploy` once for the new options.
- `/lfg list` shows open groups; `/lfg close` closes yours. The host or anyone with Manage Messages can close a card.
- **Templates** adapt Rally to any game by changing words, not code. On the dashboard (Rally → LFG templates), each template sets default roles or size, the group word ("squad", "fireteam", "raid"), every button label, the full-squad message, a requirement label ("Item level", "Rank"), which channels it can be posted in, how long posts stay open, and whether a voice channel opens. Players pick one with `/lfg create template:` (autocompleted), and anything they type still overrides the defaults. Six presets (Mythic+, Raid, Ranked, Fireteam, Bossing, Casual) are starting points. Posts keep the wording they were made with, and template edits have history and undo.

| Rally templates                                                  | Free | Pro |
| ---------------------------------------------------------------- | ---- | --- |
| Templates per server                                             | 3    | 25  |
| All wording, roles, channels, voice, lifetime                    | ✓    | ✓   |
| Notify a role when a post goes up (once per 15 min per template) |      | ✓   |

Wording is free because it's what makes Rally fit a game; Pro adds scale and pings for bigger multi-game communities. Plans are applied when templates are used, so a downgrade keeps the first three working and stops role notifications without deleting anything. Until billing exists, set a server's plan as the database owner: `insert into guild_plans (guild_id, plan) values ('<server id>', 'pro') on conflict (guild_id) do update set plan = excluded.plan;`

After pulling this change, run `pnpm commands:deploy` once: `/lfg create` has a new `template` option.

### Ops

- **`/raid create`** (Manage Events) posts a roster card: `when:2026-11-12 8pm` in the server's time zone (set once with `/raid timezone America/Chicago`, or per raid with `timezone:`), `roles:Tank 4, Healer 8, DPS 28`, an optional note and `repeat_weekly`.
- **Sign up as …** asks for an optional class or spec ("Prot", "Resto"). A full role puts you on the **bench**; when someone withdraws, the earliest benched player for that role moves up and is told so.
- The card shows each role's cap ("Tank · 2/4"), who's in with their spec, the bench, and a shortage badge ("2 Tank short") or Ready.
- **Reminders** 24 h and 30 min before ping only the players signed up, never the bench or anyone else.
- Weekly raids repost themselves after each run at the same local time, across daylight-saving changes.
- `/raid list` shows what's coming up. The host or anyone with Manage Events can cancel. A server can hold 25 scheduled raids.
- **From the website:** any member can join or leave groups and sign up for or leave raids at `/play/<server id>` (the player page, linked from Rally on the dashboard). It asks Garrison to do it, so the cards in Discord stay the source of truth.
- **Calendar:** Rally on the dashboard and the player page show five weeks of raids in the server's time zone, weekly raids included. **Make a link** under Calendar feed gives an ICS link for Google, Apple or Outlook calendars (`/calendar/<server id>/<secret>.ics`): raid names, times and notes only, never who signed up. **New link** cuts off the old one.
- **Organized raids:** `/raid create style:Organized` (or a `team:` from the roster, or **Signups → Organized** on the dashboard) posts a card that asks **Coming**, **Tentative**, **Late** or **Can't** instead of signing up by role. Garrison answers with the member's main character (or the one they brought last time) when its role is in the raid, with dropdowns to bring another character or pick a role. The card lists each role's answers with their characters, how many can't, and, for a team's raid, who hasn't answered (Social members aren't expected). Coming and Late count toward a role; Can't is kept off reminders and attendance. Members answer on the player page too. Simple raids work as before.
- **Lineups:** an organized raid's **Pick the lineup** opens a board on the dashboard: drag members who answered (or use the menu under each name, which works on phones) into groups (how many and how big, per raid; WoW teams start at groups of 5, up to 8) or onto the bench. **Fill by role** puts Coming first, then Late, then Tentative, up to each role's count, and spreads each role across the groups. **Save and post** shows the groups on the raid's card, puts anyone not in a group on the bench (so reminders and attendance follow the lineup) and pings the players picked. **Saved lineups** (10 per server) put each member back where they were. A member who answers again keeps their place; Can't takes them out of their group.
- **Raid roster:** Groups and raids → **Roster** holds raid teams (Free 1, Pro 10), each member's status (Core, Trial, Bench or Social), a note only officers see, and their characters: a main and up to 9 alts, each with a class, spec and role. A team set to World of Warcraft knows its classes and specs and fills in each spec's role. Members add their own with `/roster add` (class and spec autocomplete on WoW servers), `/roster main`, `/roster remove` and `/roster mine`, or on the player page, which can also add their Battle.net characters; `/roster team` posts a team's roster. Officers put anyone on a team with **Find a member**. On Pro, the roster shows each member's attendance over 90 days.
- **Tournaments:** `/tournament create` opens sign-ups for players or teams. `/tournament start` draws a single-elimination bracket, or a round robin. Captains report with `/tournament report`; staff confirm with `/tournament confirm`. `/tournament bracket` shows the draw. The dashboard's Tournaments page (under Groups and raids) shows the same bracket.
- **Scrims:** `/scrim challenge` posts a card the other captain accepts or declines, using the raid time zone.
- **Attendance (Pro):** turn on **Track attendance from voice** under Rally → Attendance. Anyone signed up for a raid (not the bench) or in a group who is in a voice channel in the server from 10 minutes before the start to 45 minutes after counts as there; the rest are no-shows. The dashboard shows each member's record over 90 days and lets staff correct marks on recent raids. On Free the setting is kept but tracking pauses.

### Barracks

- **Opt-in per server.** `/link` opens a private panel: your accounts, show or hide them in this server, add a RuneScape name, remove one. The dashboard's **Account** page does the same for every server at once.
- **Verified, from Discord Connections:** **Add from Discord** on the Account page imports the verified game accounts in Discord → Settings → Connections (Steam, Battle.net, Riot, Xbox, PlayStation, Epic, Bungie, Roblox). Only this flow asks Discord for `connections`; ordinary sign-in never does.
- **Verified, World of Warcraft:** Battle.net sign-in imports characters with level, class and realm. Turns on when `BNET_CLIENT_ID` and `BNET_CLIENT_SECRET` are set; register `APP_URL/auth/battlenet/callback` as the redirect.
- **Claimed, Old School RuneScape:** a name added in `/link` or on the Account page shows total and combat level from the public hiscores, refreshed every 6 h. OSRS can't prove ownership, so it's labeled claimed.
- **Claimed, RuneScape 3:** added the same way; shows total level from the public hiscores, refreshed every 6 h with OSRS.
- **Roles from game stats (Pro):** on the dashboard's Barracks page, up to 10 rules like "OSRS total level 2000+ → @Maxed" (also OSRS combat level, RuneScape total level and WoW character level). Members get the role while an account they share with the server meets a rule and lose it when none does or they stop sharing; checked every 30 minutes and right after `/link`. Roles with admin or moderation powers are never given. Claimed accounts count, so these are for flair, not access.
- **Steam and League stats:** for accounts linked through Discord Connections, the bot looks up Steam level and games owned (`STEAM_API_KEY`; games need a public profile) and the League solo queue rank of the Riot ID (`RIOT_API_KEY`), every 6 hours, so rules like "Steam level 50+" or "League Gold+" work. Signing in again keeps the stats. Riot development keys expire daily; a live bot needs Riot's production approval. Valorant ranks need Riot Sign-On approval and aren't built.
- `/roster accounts [game]` lists what members shared; the dashboard's Barracks page shows the same with verified or claimed badges. No Discord or Battle.net token is ever stored.

### Quartermaster

- **`/qm build request:"A WARDOGS section with ranked and casual LFG, a voice room and a Gold+ role for ranked"`** asks Claude for a plan and shows it as a diff. Nothing changes until the person who asked presses **Apply**.
- **Adds, changes and deletes:** it creates categories, text and voice channels and roles, and changes what exists: names, topics, slowmode, which category a channel is in, who can see and post in a channel or category, and a role's color and member permissions. It sees each channel's access, each role's permissions and the server's Community settings, so "fix my permissions" gets specific edits. New roles get only member permissions; private channels get only view, send, read history, connect and speak for the listed roles. It never touches roles with admin or moderation powers, bots' roles, roles above Garrison, or @everyone.
- **Deleting is permanent and fenced:** a plan deletes only what the admin asked for, at most 10 things, each shown as "can't be undone" before Apply. It can't delete Discord's rules, community-updates or safety-alerts channels, or any channel a Garrison setting uses. Deletions run last, after everything the plan builds.
- Every build is versioned (`v15`). **Undo** (or `/qm undo version:15`) removes what that build created and puts back everything it changed, even after a partial failure; deletions are the one thing it can't bring back. `/qm history` lists builds; the dashboard shows each plan.
- **Server templates (Pro):** on the Quartermaster page, save a server's roles, categories, channels and role permissions to your account (5 at most), then apply one in another server you own. Applying creates only what that server lacks by name, trims permissions to what Garrison holds, leaves out member-specific permissions, and is for the server owner only.
- **Limits:** everything the AI assistant does costs **supplies** from a monthly pool. A message is charged what its AI call really cost, 1 supply per $0.001 (about 3 for a typical message), and each change a plan makes is 1. A message holds the most it could cost while it runs (14) and gives back what it didn't use. Free gets 100 a month per person across all their Free servers (and 100 per server), renewing on the 1st (UTC); Pro 2,000 a month per server and Agency 7,000 shared by its servers, renewing with the billing period. A plan makes up to 80 changes. Every server is also held to 10 plan attempts and 40 chat messages an hour, failures included. Plans expire after 15 minutes. See `docs/AI_SUPPLIES_V2.md`.
- **Continuing:** a waiting plan can be revised into the next version, which replaces it; a built plan can be continued, and the next plan adds onto what it made.
- **Chat:** on the dashboard's AI assistant page, admins talk it through. Garrison asks one question at a time with quick replies, then drafts a plan (same checks and change allowance) and keeps revising it in the conversation. It can read the server's settings to answer questions, and a chat plan can change settings in Suggestions, Starboard, Voice rooms, Automod, Welcome (switches, channels, join roles), Leveling, Logs and the mod log, with the dashboard's own checks; Undo puts them back through the settings history. It can also post the server's saved role menus, ticket panels and messages. Everything the AI assistant does costs **supplies** from the monthly pool above, and each reply shows what it used.
- **Permissions:** plans can make channels read-only (or listen-only voice) with the roles that may post or speak, and give new roles member permissions from a short allowlist (files, reactions, external emoji, threads, video, voice activity, nickname). Never Administrator or anything that manages, moderates or mentions everyone.
- **Cost:** needs `ANTHROPIC_API_KEY`. Uses Claude Haiku 5.5 by default (`QM_MODEL`), at about $0.0026 a message. A supply is $0.001 of AI, so a pool can never cost more than its size: at most $2.00 a month for a Pro server and $7.00 for an Agency plan. A global daily budget is a circuit breaker: `QM_DAILY_BUDGET_USD` (default $2) plus $0.20 a day for each Pro server and $0.70 for each Agency plan; the assistant pauses until midnight UTC if it's reached. Every call's tokens and cost are recorded in `ai_usage`. See `docs/pricing.md`.

### Ledger

- Records **who did what, when**: joins and leaves (with account age), kicks, bans, timeouts, role and nickname changes, channel, role and permission edits (with exactly which permissions changed), invites, webhooks, bots added, deleted messages (author and channel), and voice joins, leaves and moves. The actor comes from Discord's audit log.
- **Message text is off by default.** With _Keep the text of deleted and edited messages_ on (Ledger settings on the dashboard), a deleted message's event keeps its text (up to 1,500 characters, and only for messages Garrison saw since its last restart) and edits are logged with the text before and after. The text lives in the event and is removed with it at retention.
- **Invites:** each join records the invite used and who made it (by comparing invite counts; needs Manage Server, and skipped during a burst of joins when counts can't tell people apart). The Ledger page shows the top inviters of the last 30 days.
- **CSV export (Pro):** _Download CSV_ on the Ledger page exports what the current filter shows, up to 20,000 events.
- `/logs settings channel:#mod-log` posts each event there; `/logs search user:@member` shows a member's recent events. The dashboard's Ledger page filters by member and event type, with paging.
- Events are kept 30 days by default (`keep_days` 7–365). Expired events are removed by a database function that the bot may call but that only deletes rows past retention, and never newer than 7 days, so a compromised bot can't erase recent history.

### Parley (tickets)

- A **panel** (designed on the dashboard with the card editor) has one button per topic. Pressing one opens a private channel, `ticket-0042`, that only the member, the staff roles and people with Manage Server can see. Garrison grants only view, send and read history (and attach files if Garrison itself may).
- **Claim** and **Close** buttons in the ticket; `/ticket close`, `/ticket claim`, `/ticket add`, `/ticket remove`, and with Pro `/ticket assist` (Bastion privately drafts a summary and a reply for staff from the ticket and the server's tags, charged in supplies). The member who opened it can close it; everything else is staff only, checked on every press against the setup as saved now.
- **Transcripts:** every message written in an open ticket is recorded, with edits (latest text) and deletions (kept, marked deleted). This is why Garrison asks for Message Content. Closed tickets keep their transcript 30 days on Free and 365 on Pro, set when the ticket closes so a later downgrade never shortens it; then the ticket, transcript and notes are deleted. The bot can delete a ticket only once it has expired (row-level security).
- The dashboard's **Tickets** page has the queue (waiting on staff, waiting on the member, unclaimed, closed), search by number, member or transcript text, each ticket's transcript with staff-only notes, and Claim and Close.
- **Modmail:** with _Members can open a ticket by DMing Garrison_ on, a member DMs Garrison, picks the server, and a staff-only ticket opens. Their DMs are relayed in (and kept in the transcript); what staff write goes to their DMs, except lines starting with `//`. Closing tells them.
- Free: 1 panel, 3 topics. Pro: 10 panels of 10 topics, a form of up to 5 questions before a ticket opens, auto-assign to the staff member with the fewest open tickets, and stats.

### Beacon (stream alerts)

- Watches a **Twitch** channel (goes live) or a **YouTube** channel (new video) and posts a card with the thumbnail and a Watch button, optionally pinging one role (never @everyone). Each stream and video is announced once: its ID is swapped in with a conditional update before posting, and a feed's first check only records what's there.
- YouTube uses the channel's public feed (no key). Twitch needs a Twitch app: set `TWITCH_CLIENT_ID` and `TWITCH_CLIENT_SECRET` (dev.twitch.tv/console); without them Twitch alerts stay off and the dashboard says so. Kick works the same way with `KICK_CLIENT_ID` and `KICK_CLIENT_SECRET` (an app from kick.com's developer settings).
- New posts from a subreddit (Reddit refuses anonymous reads from servers, so it needs a Reddit app: `REDDIT_CLIENT_ID` and `REDDIT_CLIENT_SECRET`; NSFW and pinned posts are skipped), a Bluesky account (Bluesky's public API) or any RSS or Atom feed, checked every 10 minutes, no keys. RSS addresses are fetched only from the public internet: each host is looked up first and refused if it points inside a network, redirects are followed by hand, and feeds over 2 MB are dropped.
- **Twitch subscriber role (Pro):** a manager connects their Twitch channel on Stream alerts; members whose Twitch (linked from Discord Connections) subscribes get the role, and lose it when the subscription ends. The streamer's token is used once, to read who subscribes now, and never stored: Twitch reports new and ended subscriptions to `/api/twitch/eventsub` (EventSub webhooks, signed with `TWITCH_EVENTSUB_SECRET` and refused if older than 10 minutes). The dashboard needs `TWITCH_CLIENT_ID`, `TWITCH_CLIENT_SECRET` and `TWITCH_EVENTSUB_SECRET`, and the Twitch app needs `APP_URL/auth/twitch/callback` as a redirect URL.
- Twitch is checked every 2 minutes and YouTube every 5, once per watched channel however many servers watch it. Every request has a timeout; provider text is made inert before it's posted.
- Free: 3 alerts with the standard look. Pro: 25, with your own message (`{name}`, `{title}`, `{game}`, `{url}`) and color. Set up on the dashboard's Alerts page with a live preview.

### Spoils (giveaways)

- Started from the dashboard's Giveaways page: a prize, 1 to 20 winners, 30 minutes to 2 weeks, and a channel. Members press **Enter** (and can leave again); the card's entry count updates within a minute.
- When time's up the minute sweep draws winners with a secure random draw, each entry weighing as much as its entries, and replies to the card naming them (the only pings). A draw is claimed by a conditional update, so it happens once. **Draw now**, **Cancel** and **Draw again** (new winners, never anyone drawn before) are on the dashboard.
- Also from Discord: `/giveaway start`, `end`, `reroll` and `cancel` (Manage Server).
- Free: 2 running at once, open to everyone. Pro: 20, entry rules (a role, or a level from Ranks), up to 3 bonus-entry roles, repeating ("Run again when it ends") and the card's color.

### Honors (starboard)

- When a message collects the server's emoji (⭐ by default) as many times as it asks (3 by default), Garrison reposts it to the starboard channel: the count, who wrote it and where, their text and first image, and a Jump button. Later reactions update the count. Mentions in the repost never ping.
- The author's own reaction doesn't count unless the server says so; bots' messages, the board itself and ignored channels never reach it; messages from age-restricted channels only go to an age-restricted board.
- Only the message's IDs and its star count are stored, never its text. A repost is claimed before it's posted, so a message reaches the board once.
- Free: everything. Pro: the board's color and one of the server's own emoji. Set up on the dashboard's Starboard page.
- Role menus and ticket topics can use the server's own emoji on Pro too: type `:name:` on the dashboard.

### Ranks

- **Off by default.** Turn it on with `/ranks settings enabled:true`. Members then earn 15–25 XP for chatting, at most once a minute. The cooldown is enforced in the database, so spam and multiple bot processes can't farm XP. Only who posted and when is used: no message content.
- **`/rank [user]`** posts a rank card image: avatar, name, rank, level and the XP bar. **`/leaderboard`** shows the top 10. Both are open to everyone, one lookup per person every 10 s.
- **Rank cards** are drawn by the bot with `@napi-rs/canvas` and the brand's fonts (bundled from npm, since the container has none), and cached until something on the card changes. On Pro a server picks a background (a preset, or an image uploaded to Discord: the bot fetches images only from Discord's CDN, 4 MB and 5 s at most), an accent color, up to 4 details members fill in with **`/rankcard`**, and the game accounts members share with the roster. Set it on the dashboard's Ranks page, with a live preview.
- **Voice XP:** a switch in Ranks settings gives 10 XP a minute in voice, only with at least one other person listening, never while deafened or in the AFK channel. It shares the once-a-minute cooldown with messages, so nobody earns twice.
- **XP boosts (Pro):** up to 10 multipliers (×0.5 to ×3) for a role, channel or category, or No XP in places like a bot-commands channel. The biggest that applies counts and No XP always wins. On Free they're kept but not applied.
- **Seasons (Pro):** on the Ranks page, **End this season** keeps the final top 100 (shown there by season), then resets everyone's XP and level so the next season starts even. Reward roles stay. Garrison does it from the dashboard's request queue after re-checking Manage Server and the plan, and posts the top 3 in the level-up channel if there is one.
- **Import:** administrators can bring levels over from MEE6's public leaderboard, a Lurkr JSON export, or a CSV (`user_id` plus `level` and/or `xp`). The preview maps each member onto Garrison's curve; applying it can be undone.
- **Level-ups** are announced where the member leveled up, in one channel, or not at all, and never ping.
- **Rewards:** `/ranks reward level:10 role:@Veteran` gives a role at a level (`unreward`, `rewards` to manage). Roles with moderation or admin powers, integration roles and roles above Garrison are refused when set _and_ skipped at grant time, so editing a reward role later can't hand out power.
- The dashboard has a Ranks page with the leaderboard and rewards.

### Votes (Top.gg and discordbotlist.com)

- **`/vote`** (everyone) links to Garrison's page on each bot list that's set up, says when each one lets the member vote again, and shows this server's reward. Nothing in Garrison needs a vote: they're a thank-you, never a gate (Top.gg's voting guidelines).
- **Rewards:** with the economy on, each vote pays **Coins for a vote** (Economy → Setup → Voting for Garrison, default 100, 0 or off for none) in the server the member voted from, within a minute. Top.gg's link carries the server (`?guild=`) and weekend votes pay twice; discordbotlist.com can't say which server, so its vote counts where the member opened `/vote` in the 2 hours before. A vote is claimed before it's paid, so it's paid once.
- **AI assistant supplies:** each vote also gives the server it counts in **10 supplies**, at most **100 a month** per server (UTC), whether or not the economy is on. They're used after the monthly pool runs out, like a free supply pack, and last 30 days. Only the database function `grant_vote_supplies` can grant them (once per claimed vote, serialized per server), so the cap holds even if the bot is misused. Worst case $0.10 of AI a server a month; Smart mode still needs Pro. The Plan and AI assistant pages count them with packs ("extra from packs and votes"); the Plan page's list of bought packs leaves them out.
- **Reminders (opt-in):** **Remind me** in `/vote` makes Garrison DM the member when they can vote again (12 hours later on each list), with the vote link and **Stop reminders**. Nobody is DMed without pressing it.
- **Webhooks:** the dashboard takes `https://dash.garrisonbot.com/api/votes/topgg` (signed v1 webhooks, or v0 with the secret as Authorization; `TOPGG_WEBHOOK_SECRET`) and `https://dash.garrisonbot.com/api/votes/dbl` (`DBL_WEBHOOK_SECRET`). Anything unsigned is a 403; a webhook sent twice is recorded once.
- **Server count:** with `TOPGG_TOKEN` or `DBL_TOKEN` on the bot, Garrison posts its server count to that list every 30 minutes, and `/vote` shows that list. With neither, `/vote` says voting opens soon. If discordbotlist.com's page isn't at the application ID, set `DBL_SLUG`.
- Votes and the reminder choice are in Download your data and removed by Erase your data (coins already paid stay in each server's ledger).

### Utilities

- **Roles back on rejoin:** a member who leaves keeps their roles for 180 days and gets them back on rejoining (never a bot's role, one above Garrison's, or one with moderation powers; a server can skip more).
- **Timed roles:** `/temprole give|remove|list` (Manage Roles) gives a role for 30m to 365d; the sweep takes it off when it's up.
- **Sticky messages** posted again at the bottom of a channel 10 seconds after chat goes quiet, and **self-clearing channels** that delete messages older than 1 hour to 14 days, pins kept if wanted. Free 1 of each and 25 timed roles; Pro 10, 10 and 1,000.

### Health

`/health` checks Garrison's permissions per module, its role position (roles with moderation powers above Garrison are anti-nuke's blind spot), the log and alert channels, the verify and staff roles, and whether protections are on. If permissions are wrong, a **Fix permissions** button re-invites Garrison with exactly the set it uses (never Administrator, and it warns if Garrison has it).

### Metrics and status

The bot keeps a few counts, never content: messages per server per UTC day, when each member last posted (throttled to once every 15 minutes), hourly p50/p95 of how fast each command got its first reply, and a heartbeat each minute. `/health` results are saved, and refreshed for every server every 30 minutes. The Overview shows these numbers, and `/status` is a public page with the current state, 30-day uptime and command reply times. Uptime counts from the first heartbeat, so a new install isn't shown as down.

### Intents

`Guilds`, `Guild Moderation` (audit log, for anti-nuke), `Guild Voice States` (Rally), `Guild Messages` (Ranks, tickets), `Guild Message Reactions` (the starboard), `Direct Messages` (modmail), `Guild Invites` (which invite a member used), and two privileged intents: **Server Members** and **Message Content** (ticket transcripts). Turn both on under Bot → Privileged Gateway Intents in the Developer Portal, or login fails with "Used disallowed intents". Past 100 servers, Discord must approve Message Content for the bot.

## Dashboard

`apps/web` serves the public landing page at `/` and the dashboard. The landing page covers the modules, security and pricing, with an **Add to Discord** button that requests exactly the permissions `/health` checks (set `DISCORD_CLIENT_ID`).

The dashboard: Sign in with Discord to see the servers you manage, switch between them from the top bar, search settings, members and cases (⌘K / Ctrl+K), and pick a light or dark theme. An **Overview** (active members, messages today, mod actions, command reply p95, the latest Quartermaster build, saved health checks with a Fix permissions button, open groups, next raid, Gatehouse status, recent cases), **Watch** (the escalation ladder, editable up to five steps, and the latest 50 cases, searchable by member or case number), **Gatehouse** (lockdown, anti-raid and anti-nuke settings) and **Rally** (open groups and raid rosters by role; create a raid, move a player off the bench, or post a call for missing roles, which Garrison then does in Discord) and **Gatehouse** (lock and lift the server, post the Verify button, restore quarantined roles, and owner-only anti-nuke), **Settings**: Watch, Gatehouse anti-raid, staff roles and verification, the raid time zone, Ranks (on or off, where level-ups go) and Ledger (channel, 7 to 365 days of retention), with a history of every change and one-click **Undo**. Anti-nuke and the trusted list stay owner-only commands in Discord, and Ranks rewards stay in `/ranks reward`.

**Who else gets in** (Settings → Access, managers only): a person or role as a **Viewer** (sees every page) or an **Editor** (changes every page, short of what acts on members or the server through the bot). **Access groups** (Free 2, Pro 15) are finer: a named group of people and roles gets None, View or Edit on each of 24 areas (Moderation, Giveaways, Groups and raids…), and can be trusted with manager-only actions by family (moderate members, lockdown, backups and templates, coins and purchases, verification decisions, applying AI builds, new seasons). Every page, action and request checks its area on the dashboard, and the bot checks requests again. Group members see only their areas in the menu, a line saying what they can do, the server under "Shared with you", and `/access` in Discord tells them privately. Who has access, member pages, the public page and the plan always stay with Manage Server; Discord commands keep following Discord's own permissions.

```sh
pnpm --filter @garrison/web dev     # http://localhost:3000
```

Set `APP_URL`, `DISCORD_CLIENT_SECRET` and `WEB_DATABASE_URL` in `.env`, and add `APP_URL/auth/callback` as an OAuth2 redirect in the Developer Portal. See SECURITY.md for how sign-in is protected.

## Deploying

**Fastest: [GO-LIVE.md](GO-LIVE.md)**, a browser-only checklist that deploys to Cloudflare from GitHub Actions. Details and other routes: **[DEPLOY.md](DEPLOY.md)**: Cloudflare (the dashboard as a Worker with Hyperdrive, the bot as one always-on Container), Discord Developer Portal settings, turning on the database roles, a one-server `docker compose` setup with automatic HTTPS, and `pnpm preflight` (or `node dist/preflight.js` in the image), which checks the token, intents, database roles and schema before you go live.

## Getting started

Requirements: Node 22+, pnpm 10 (`corepack enable`).

```sh
pnpm install
cp .env.example .env        # fill in Discord and Supabase values
pnpm db:migrate             # apply migrations to Supabase
pnpm commands:deploy        # register slash commands
pnpm dev                    # run the bot with reload
```

**Discord app setup:** create an application in the [Developer Portal](https://discord.com/developers/applications), add a bot, and invite it with the `bot` and `applications.commands` scopes plus these permissions: Moderate Members, Kick Members, Ban Members, Manage Messages, Manage Channels, Manage Roles, Manage Server (to pause invites), Manage Webhooks (ticket replies from the dashboard), View Audit Log (for anti-nuke), Connect (Rally voice), Read Message History, Send Messages, Embed Links. Drag Garrison's role above the roles it moderates.

**Supabase:** project `Garrison` (`pijtbyfnhdxhtyidgcda`, us-west-2) has every migration applied. The bot runs as the least-privilege `garrison_bot` role, and the public Data API can reach nothing. Enable the role's login once as described in [SECURITY.md](SECURITY.md#enabling-the-bot-role).

## Security

See [SECURITY.md](SECURITY.md) for the principles and the checklists for new tables and commands.

## Scripts

| Command                                        | What it does                                                                       |
| ---------------------------------------------- | ---------------------------------------------------------------------------------- |
| `pnpm dev`                                     | Run the bot with `tsx watch`                                                       |
| `pnpm build`                                   | Bundle the bot to `apps/bot/dist`                                                  |
| `pnpm test`                                    | Unit tests, plus DB tests on in-memory Postgres (PGlite) using the real migrations |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | Types and Biome                                                                    |
| `pnpm db:generate`                             | Create a migration after editing `packages/db/src/schema.ts`                       |
| `pnpm db:migrate`                              | Apply migrations (uses `DATABASE_MIGRATION_URL`)                                   |
| `pnpm commands:deploy`                         | Register slash commands (to `DISCORD_DEV_GUILD_ID` if set, else globally)          |

## Brand

Copy follows the Garrison Brand Guide: calm, brief, specific. Sentence case, numbers over adjectives, every confirmation offers undo, errors give the fix, no "Powered by" footers. Colors and fonts come from `@garrison/brand`, which mirrors the design system tokens.
