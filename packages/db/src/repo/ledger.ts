import { and, asc, desc, eq, gte, inArray, lt, or, type SQL, sql } from "drizzle-orm";
import type { Db } from "../client";
import { type LedgerSettings, ledgerEvents, ledgerSettings, type NewLedgerEvent } from "../schema";

export async function getLedgerSettings(db: Db, guildId: string): Promise<LedgerSettings> {
  const [row] = await db.select().from(ledgerSettings).where(eq(ledgerSettings.guildId, guildId));
  return (
    row ?? {
      guildId,
      channelId: null,
      retentionDays: 30,
      keepMessageText: false,
      updatedAt: new Date(0),
    }
  );
}

export async function updateLedgerSettings(
  db: Db,
  guildId: string,
  patch: Partial<Pick<LedgerSettings, "channelId" | "retentionDays">>,
) {
  const [row] = await db
    .insert(ledgerSettings)
    .values({ guildId, ...patch })
    .onConflictDoUpdate({
      target: ledgerSettings.guildId,
      set: { ...patch, updatedAt: new Date() },
    })
    .returning();
  if (!row) throw new Error("Ledger settings upsert returned no row");
  return row;
}

export async function recordLedgerEvent(db: Db, event: NewLedgerEvent) {
  const [row] = await db.insert(ledgerEvents).values(event).returning();
  if (!row) throw new Error("Ledger insert returned no row");
  return row;
}

export interface LedgerFilter {
  guildId: string;
  /** Matches the actor or the target. */
  userId?: string;
  /** Matches who did it only. */
  actorId?: string;
  channelId?: string;
  /** One type, or any of several. */
  type?: string | readonly string[];
  /** Events at or after `from`, and before `to`. */
  from?: Date;
  to?: Date;
}

export interface LedgerQuery extends LedgerFilter {
  /** Return events with an id below this (for "older" pages). */
  before?: number;
  limit?: number;
}

function matching(q: LedgerFilter): SQL[] {
  const out: (SQL | undefined)[] = [eq(ledgerEvents.guildId, q.guildId)];
  if (q.userId)
    out.push(or(eq(ledgerEvents.actorId, q.userId), eq(ledgerEvents.targetId, q.userId)));
  if (q.actorId) out.push(eq(ledgerEvents.actorId, q.actorId));
  if (q.channelId) out.push(eq(ledgerEvents.channelId, q.channelId));
  if (typeof q.type === "string") out.push(eq(ledgerEvents.type, q.type));
  else if (q.type) out.push(inArray(ledgerEvents.type, [...q.type]));
  if (q.from) out.push(gte(ledgerEvents.createdAt, q.from));
  if (q.to) out.push(lt(ledgerEvents.createdAt, q.to));
  return out.filter((c): c is SQL => c !== undefined);
}

/** Newest first, filtered, paged by id. */
export async function searchLedger(db: Db, q: LedgerQuery) {
  const limit = Math.min(Math.max(q.limit ?? 50, 1), 100);
  const conditions = matching(q);
  if (q.before) conditions.push(lt(ledgerEvents.id, q.before));
  return db
    .select()
    .from(ledgerEvents)
    .where(and(...conditions))
    .orderBy(desc(ledgerEvents.id))
    .limit(limit);
}

/** Remove events past each server's retention. Runs as the database owner via ledger_prune(). */
export async function pruneLedger(db: Db): Promise<number> {
  const result = await db.execute<{ ledger_prune: number }>(
    sql`select ledger_prune() as ledger_prune`,
  );
  const rows = (
    Array.isArray(result) ? result : (result as { rows: { ledger_prune: number }[] }).rows
  ) as {
    ledger_prune: number;
  }[];
  return Number(rows[0]?.ledger_prune ?? 0);
}

/** Who brought the most members in over the last `days` days, from joins with a known invite. */
export async function topInviters(db: Db, guildId: string, days = 30, limit = 10) {
  const since = new Date(Date.now() - days * 86_400_000);
  const rows = await db
    .select({
      inviterId: sql<string>`${ledgerEvents.data}->>'inviterId'`,
      inviterName: sql<string | null>`max(${ledgerEvents.data}->>'inviterName')`,
      joins: sql<number>`count(*)::int`,
    })
    .from(ledgerEvents)
    .where(
      and(
        eq(ledgerEvents.guildId, guildId),
        eq(ledgerEvents.type, "member_join"),
        gte(ledgerEvents.createdAt, since),
        sql`${ledgerEvents.data} ? 'inviterId' AND ${ledgerEvents.data}->>'inviterId' IS NOT NULL`,
      ),
    )
    .groupBy(sql`${ledgerEvents.data}->>'inviterId'`)
    .orderBy(sql`count(*) desc`)
    .limit(limit);
  return rows;
}

/** Every event matching the filters, oldest first, for a CSV download (capped). */
export async function exportLedger(db: Db, q: LedgerFilter, limit = 20_000) {
  return db
    .select()
    .from(ledgerEvents)
    .where(and(...matching(q)))
    .orderBy(asc(ledgerEvents.id))
    .limit(limit);
}
