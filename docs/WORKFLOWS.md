# Workflows

When something happens → if these hold → do these. Planned as section 9 of `REVAMP_V3.md`; built
2026-12-26. The rules are in `packages/db/src/workflows.ts`, the engine in
`apps/bot/src/modules/workflows/`, the page at `/servers/<id>/workflows`.

## What one is made of

| Part                        | Choices                                                                                                                                                                                                    |
| --------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| When (one)                  | Joins, passes verification, gets a role, loses a role, boosts, reaches a level, links a proven game account, misses a raid, gets a moderation case, opens a ticket, sends an application, has one accepted |
| If (up to 3, all must hold) | Has a role, doesn't have it, account younger or older than N days, level at least N, missed at least N raids in 30 days                                                                                    |
| Then (up to 5, in order)    | Give a role (for good or for some hours), take a role, post in a channel (can ping one role), DM the member, wait from 1 minute to a week                                                                  |

Texts can use `{user}`, `{name}`, `{server}`, `{count}` and `{what}` (the level, the raid, the
reason, the topic). Free keeps 3 workflows, Pro 25. Past the limit the extra ones pause.

## Rules that keep it safe

- Garrison never gives a role that's a bot's, above its own, or has moderation or admin powers. It
  checks when saving and again when it runs.
- Nothing pings except the one role a post names. @everyone and @here are refused.
- Workflows don't set each other off: a role a workflow gave or took starts nothing.
- One workflow runs at most once a minute for one member, and a server 60 times a minute.
- Joins during a raid or lockdown start nothing, like welcomes.
- No step warns, kicks or bans. Moderation stays with automod, escalation and staff.
- Staff can pause them for one server or all (`/staff/controls`, "Workflows").

## Seeing that it works

Each run is kept 30 days (`workflow_runs`): who, which workflow, and what went wrong if a step
failed. The page lists them. A run whose conditions didn't hold isn't kept.

**Try it** dry-runs the open workflow against a sample member: the conditions, and what each
step would say or do. Nothing is posted, given or sent.

A **wait** parks the rest of the run in `workflow_waits`. The minute sweep picks it up when the
time is up, including after a restart. The same Node bot runs on the Cloudflare container.

## Not in this version

Webhooks to other services.

## Deploying it

Migration `0114` must be applied before the dashboard and bot are deployed: both read the new table.
Wait steps need migration `0120` (`0118` and `0119` are reserved by parallel pull requests).
