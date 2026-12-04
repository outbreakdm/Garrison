import { and, asc, count, desc, eq, inArray, min, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  dashboardActions,
  type JobRun,
  jobRuns,
  type Release,
  releases,
  type WebhookHealth,
  webhookHealth,
} from "../schema";

/** System health for the staff pages (docs/ROADMAP.md S4). */

export interface JobRunUpdate {
  name: string;
  everyMs: number;
  lastStartedAt: Date | null;
  lastOkAt: Date | null;
  lastErrorAt: Date | null;
  lastError: string | null;
  lastMs: number | null;
  /** Runs and errors since the last write, added to the totals. */
  runs: number;
  errors: number;
}

/** Bot side: write what each job did since the last write. Times only move forward. */
export async function saveJobRuns(db: Db, rows: JobRunUpdate[]) {
  for (const r of rows) {
    await db
      .insert(jobRuns)
      .values({
        name: r.name.slice(0, 80),
        everyMs: r.everyMs,
        lastStartedAt: r.lastStartedAt,
        lastOkAt: r.lastOkAt,
        lastErrorAt: r.lastErrorAt,
        lastError: r.lastError?.slice(0, 500) ?? null,
        lastMs: r.lastMs,
        runs: r.runs,
        errors: r.errors,
      })
      .onConflictDoUpdate({
        target: jobRuns.name,
        set: {
          everyMs: sql`excluded.every_ms`,
          lastStartedAt: sql`greatest(${jobRuns.lastStartedAt}, excluded.last_started_at)`,
          lastOkAt: sql`greatest(${jobRuns.lastOkAt}, excluded.last_ok_at)`,
          lastErrorAt: sql`greatest(${jobRuns.lastErrorAt}, excluded.last_error_at)`,
          lastError: sql`coalesce(excluded.last_error, ${jobRuns.lastError})`,
          lastMs: sql`coalesce(excluded.last_ms, ${jobRuns.lastMs})`,
          runs: sql`${jobRuns.runs} + excluded.runs`,
          errors: sql`${jobRuns.errors} + excluded.errors`,
          updatedAt: sql`now()`,
        },
      });
  }
}

export interface JobState extends JobRun {
  /** Not worked in three of its periods (or never, if it started that long ago). */
  overdue: boolean;
  /** Its last run failed. */
  failing: boolean;
}

/** Every job, overdue and failing first. */
export async function listJobRuns(db: Db, now = new Date()): Promise<JobState[]> {
  const rows = await db.select().from(jobRuns).orderBy(asc(jobRuns.name));
  return rows
    .map((r) => {
      const since = r.lastOkAt ?? r.lastStartedAt;
      const overdue = !since || now.getTime() - since.getTime() > 3 * r.everyMs;
      const failing =
        !!r.lastErrorAt && (!r.lastOkAt || r.lastErrorAt.getTime() > r.lastOkAt.getTime());
      return { ...r, overdue, failing };
    })
    .sort((a, b) => Number(b.overdue || b.failing) - Number(a.overdue || a.failing));
}

export type WebhookSource = "stripe" | "twitch" | "topgg" | "dbl";

/** Dashboard side: one delivery from a webhook, good or bad. Never throws. */
export async function recordWebhook(db: Db, source: WebhookSource, ok: boolean, note?: string) {
  const now = new Date();
  await db
    .insert(webhookHealth)
    .values({
      source,
      lastOkAt: ok ? now : null,
      lastFailAt: ok ? null : now,
      lastFail: ok ? null : (note ?? "failed").slice(0, 300),
      failsInRow: ok ? 0 : 1,
      oks: ok ? 1 : 0,
      fails: ok ? 0 : 1,
    })
    .onConflictDoUpdate({
      target: webhookHealth.source,
      set: ok
        ? { lastOkAt: now, failsInRow: 0, oks: sql`${webhookHealth.oks} + 1` }
        : {
            lastFailAt: now,
            lastFail: (note ?? "failed").slice(0, 300),
            failsInRow: sql`${webhookHealth.failsInRow} + 1`,
            fails: sql`${webhookHealth.fails} + 1`,
          },
    })
    .catch(() => {});
}

export function listWebhookHealth(db: Db): Promise<WebhookHealth[]> {
  return db.select().from(webhookHealth).orderBy(asc(webhookHealth.source));
}

/**
 * Note that this version of the bot or the dashboard is running. Never throws: gives back the
 * error instead (null when the version is recorded, or was already), so a caller can retry it
 * or log why.
 */
export async function recordRelease(
  db: Db,
  component: "bot" | "web",
  version: string,
): Promise<unknown> {
  if (!version || version.length > 64) return null;
  return db
    .insert(releases)
    .values({ component, version })
    .onConflictDoNothing()
    .then(
      () => null,
      (error: unknown) => error ?? new Error("Recording the version failed"),
    );
}

/** Versions, newest first. */
export function listReleases(db: Db, limit = 20): Promise<Release[]> {
  return db.select().from(releases).orderBy(desc(releases.firstSeenAt)).limit(limit);
}

/** Dashboard requests waiting or running now, and how long the oldest has waited. */
export async function requestQueue(db: Db) {
  const [row] = await db
    .select({ n: count(), oldest: min(dashboardActions.createdAt) })
    .from(dashboardActions)
    .where(inArray(dashboardActions.status, ["pending", "running"]));
  const [running] = await db
    .select({ n: count() })
    .from(dashboardActions)
    .where(and(eq(dashboardActions.status, "running")));
  return {
    waiting: Number(row?.n ?? 0),
    running: Number(running?.n ?? 0),
    oldestAt: row?.oldest ? new Date(row.oldest) : null,
  };
}
