import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  gte,
  inArray,
  max,
  min,
  type SQL,
  sql,
} from "drizzle-orm";
import type { Db } from "../client";
import { type ErrorEvent, errorEvents, type NewErrorEvent } from "../schema";

/** The staff error log (schema.ts errorEvents). Written by the bot and the dashboard. */

/** Save a batch of errors. Never throws: the error log must not become its own error. */
export async function recordErrors(db: Db, rows: NewErrorEvent[]): Promise<boolean> {
  if (!rows.length) return true;
  try {
    await db.insert(errorEvents).values(rows);
    return true;
  } catch {
    return false;
  }
}

export interface ErrorFilter {
  since: Date;
  source?: "bot" | "web";
  level?: "error" | "warn";
  guildId?: string;
  userId?: string;
  fingerprint?: string;
}

function where(f: ErrorFilter): SQL | undefined {
  return and(
    gte(errorEvents.createdAt, f.since),
    f.source ? eq(errorEvents.source, f.source) : undefined,
    f.level ? eq(errorEvents.level, f.level) : undefined,
    f.guildId ? eq(errorEvents.guildId, f.guildId) : undefined,
    f.userId ? eq(errorEvents.userId, f.userId) : undefined,
    f.fingerprint ? eq(errorEvents.fingerprint, f.fingerprint) : undefined,
  );
}

export interface ErrorGroup {
  fingerprint: string;
  source: string;
  level: string;
  context: string | null;
  message: string;
  count: number;
  servers: number;
  users: number;
  firstAt: Date;
  lastAt: Date;
  lastCode: string;
}

/** Errors grouped by fingerprint, the most recent first. */
export async function listErrorGroups(db: Db, f: ErrorFilter, limit = 100): Promise<ErrorGroup[]> {
  const rows = await db
    .select({
      fingerprint: errorEvents.fingerprint,
      source: max(errorEvents.source),
      level: max(errorEvents.level),
      context: max(errorEvents.context),
      count: count(),
      servers: countDistinct(errorEvents.guildId),
      users: countDistinct(errorEvents.userId),
      firstAt: min(errorEvents.createdAt),
      lastAt: max(errorEvents.createdAt),
    })
    .from(errorEvents)
    .where(where(f))
    .groupBy(errorEvents.fingerprint)
    .orderBy(desc(max(errorEvents.createdAt)))
    .limit(limit);
  if (!rows.length) return [];
  // The newest of each problem, by time: its message and reference.
  const latest = await db
    .selectDistinctOn([errorEvents.fingerprint], {
      fingerprint: errorEvents.fingerprint,
      message: errorEvents.message,
      code: errorEvents.code,
    })
    .from(errorEvents)
    .where(
      and(
        where(f),
        inArray(
          errorEvents.fingerprint,
          rows.map((r) => r.fingerprint),
        ),
      ),
    )
    .orderBy(errorEvents.fingerprint, desc(errorEvents.createdAt), desc(errorEvents.id));
  const byFingerprint = new Map(latest.map((l) => [l.fingerprint, l]));
  return rows.map((r) => ({
    fingerprint: r.fingerprint,
    source: r.source ?? "bot",
    level: r.level ?? "error",
    context: r.context,
    message: byFingerprint.get(r.fingerprint)?.message ?? "",
    count: Number(r.count),
    servers: Number(r.servers),
    users: Number(r.users),
    firstAt: new Date(r.firstAt ?? 0),
    lastAt: new Date(r.lastAt ?? 0),
    lastCode: byFingerprint.get(r.fingerprint)?.code ?? "",
  }));
}

/** Single errors, newest first. */
export function listErrors(db: Db, f: ErrorFilter, limit = 50): Promise<ErrorEvent[]> {
  return db
    .select()
    .from(errorEvents)
    .where(where(f))
    .orderBy(desc(errorEvents.createdAt))
    .limit(limit);
}

/** The error (or errors, for a dashboard digest seen more than once) with this reference. */
export function getErrorsByCode(db: Db, code: string): Promise<ErrorEvent[]> {
  return db
    .select()
    .from(errorEvents)
    .where(eq(errorEvents.code, code))
    .orderBy(desc(errorEvents.createdAt))
    .limit(20);
}

/** How many errors (and warnings) per hour, for the last `hours` hours. */
export async function errorsPerHour(db: Db, hours = 48, now = new Date()) {
  const since = new Date(now.getTime() - hours * 3_600_000);
  const rows = await db
    .select({
      hour: sql<string>`date_trunc('hour', ${errorEvents.createdAt})`,
      errors: sql<number>`count(*) filter (where ${errorEvents.level} = 'error')`,
      warnings: sql<number>`count(*) filter (where ${errorEvents.level} = 'warn')`,
    })
    .from(errorEvents)
    .where(gte(errorEvents.createdAt, since))
    .groupBy(sql`1`)
    .orderBy(sql`1`);
  return rows.map((r) => ({
    hour: new Date(r.hour),
    errors: Number(r.errors),
    warnings: Number(r.warnings),
  }));
}
