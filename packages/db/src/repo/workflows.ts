import { and, count, desc, eq, gte, inArray, isNull, lt, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  linkedAccounts,
  memberXp,
  opsEvents,
  opsSignups,
  rosterShares,
  workflowRuns,
  workflowSettings,
} from "../schema";
import { WORKFLOW_RUN_DAYS, type WorkflowEvent } from "../workflows";

/** Workflows (docs/WORKFLOWS.md): the list, its runs, and what conditions ask about. */

export async function getWorkflows(db: Db, guildId: string) {
  const [row] = await db
    .select({ workflows: workflowSettings.workflows })
    .from(workflowSettings)
    .where(eq(workflowSettings.guildId, guildId));
  return row?.workflows ?? [];
}

/** Servers with a workflow started by this event, for the bot's sweeps. */
export async function listWorkflowGuilds(db: Db, event: WorkflowEvent) {
  const rows = await db
    .select({ guildId: workflowSettings.guildId })
    .from(workflowSettings)
    .where(sql`${workflowSettings.workflows} @> ${JSON.stringify([{ event }])}::jsonb`);
  return rows.map((r) => r.guildId);
}

export async function recordWorkflowRun(
  db: Db,
  run: {
    guildId: string;
    workflowId: string;
    workflowName: string;
    userId: string;
    username: string;
    /** What went wrong, in a sentence. Null: every step worked. */
    problem: string | null;
  },
) {
  await db.insert(workflowRuns).values(run);
}

export async function listWorkflowRuns(db: Db, guildId: string, limit = 20) {
  return db
    .select()
    .from(workflowRuns)
    .where(eq(workflowRuns.guildId, guildId))
    .orderBy(desc(workflowRuns.createdAt))
    .limit(limit);
}

/** How often each has run since a date, and how many of those had a problem. */
export async function countWorkflowRuns(db: Db, guildId: string, since: Date) {
  const rows = await db
    .select({
      workflowId: workflowRuns.workflowId,
      runs: count(),
      problems: count(workflowRuns.problem),
    })
    .from(workflowRuns)
    .where(and(eq(workflowRuns.guildId, guildId), gte(workflowRuns.createdAt, since)))
    .groupBy(workflowRuns.workflowId);
  return new Map(rows.map((r) => [r.workflowId, { runs: r.runs, problems: r.problems }]));
}

export async function pruneWorkflowRuns(db: Db, now = new Date()) {
  await db
    .delete(workflowRuns)
    .where(lt(workflowRuns.createdAt, new Date(now.getTime() - WORKFLOW_RUN_DAYS * 86_400_000)));
}

/** Whether this one already ran for them since a moment (a sweep looks at the same hour again). */
export async function workflowRanFor(
  db: Db,
  run: { guildId: string; workflowId: string; userId: string },
  since: Date,
) {
  const [row] = await db
    .select({ id: workflowRuns.id })
    .from(workflowRuns)
    .where(
      and(
        eq(workflowRuns.guildId, run.guildId),
        eq(workflowRuns.workflowId, run.workflowId),
        eq(workflowRuns.userId, run.userId),
        gte(workflowRuns.createdAt, since),
      ),
    )
    .limit(1);
  return Boolean(row);
}

export async function memberLevel(db: Db, guildId: string, userId: string) {
  const [row] = await db
    .select({ level: memberXp.level })
    .from(memberXp)
    .where(and(eq(memberXp.guildId, guildId), eq(memberXp.userId, userId)));
  return row?.level ?? 0;
}

export async function raidsMissedSince(db: Db, guildId: string, userId: string, since: Date) {
  const [row] = await db
    .select({ n: count() })
    .from(opsSignups)
    .innerJoin(opsEvents, eq(opsEvents.id, opsSignups.eventId))
    .where(
      and(
        eq(opsEvents.guildId, guildId),
        eq(opsSignups.userId, userId),
        eq(opsSignups.attended, false),
        gte(opsEvents.startsAt, since),
      ),
    );
  return row?.n ?? 0;
}

/** Raids by id, for naming the one someone missed. */
export async function raidTitles(db: Db, ids: string[]) {
  if (!ids.length) return new Map<string, { guildId: string; title: string }>();
  const rows = await db
    .select({ id: opsEvents.id, guildId: opsEvents.guildId, title: opsEvents.title })
    .from(opsEvents)
    .where(inArray(opsEvents.id, ids));
  return new Map(rows.map((r) => [r.id, r]));
}

/** Proven accounts linked, or first shown in this server, since a moment. The website links them. */
export async function provenLinksSince(db: Db, guildId: string, since: Date) {
  return db
    .select({
      id: linkedAccounts.id,
      userId: linkedAccounts.userId,
      provider: linkedAccounts.provider,
      displayName: linkedAccounts.displayName,
    })
    .from(linkedAccounts)
    .innerJoin(
      rosterShares,
      and(
        eq(rosterShares.userId, linkedAccounts.userId),
        eq(rosterShares.guildId, guildId),
        isNull(rosterShares.removedAt),
      ),
    )
    .where(
      and(
        eq(linkedAccounts.verified, true),
        isNull(linkedAccounts.removedAt),
        or(gte(linkedAccounts.createdAt, since), gte(rosterShares.sharedAt, since)),
      ),
    )
    .limit(200);
}
