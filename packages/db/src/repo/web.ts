import { and, count, desc, eq, gt, gte, inArray, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import type { GuildPlan } from "../plans";
import {
  type CaseAction,
  gatehouseSettings,
  guildActivityDaily,
  guildPlans,
  guilds,
  lfgPosts,
  lockdowns,
  modCases,
  opsEvents,
  quarantines,
  watchSettings,
  webSessions,
} from "../schema";

// --- Sessions --------------------------------------------------------------

export interface CreateSessionInput {
  tokenHash: string;
  userId: string;
  username: string;
  manageableGuildIds: string[];
  manageableGuilds?: { id: string; name: string; icon: string | null }[];
  /** Every server they were in at login, for servers shared with them by role. */
  memberGuildIds?: string[];
  expiresAt: Date;
  /** Two-factor authentication was on for the Discord account at sign-in. */
  mfa?: boolean;
}

export async function createWebSession(db: Db, input: CreateSessionInput) {
  await db.insert(webSessions).values(input);
}

/** A live session: not revoked and not expired. */
export async function getWebSession(db: Db, tokenHash: string, now = new Date()) {
  const [row] = await db
    .select()
    .from(webSessions)
    .where(
      and(
        eq(webSessions.tokenHash, tokenHash),
        isNull(webSessions.revokedAt),
        gt(webSessions.expiresAt, now),
      ),
    );
  return row ?? null;
}

export async function touchWebSession(db: Db, tokenHash: string) {
  await db
    .update(webSessions)
    .set({ lastSeenAt: new Date() })
    .where(eq(webSessions.tokenHash, tokenHash));
}

export async function revokeWebSession(db: Db, tokenHash: string) {
  await db
    .update(webSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(webSessions.tokenHash, tokenHash), isNull(webSessions.revokedAt)));
}

// --- Dashboard reads -------------------------------------------------------

/** Guilds Garrison is currently in, out of `ids`. */
export async function listActiveGuilds(db: Db, ids: string[]) {
  if (!ids.length) return [];
  return db
    .select({ id: guilds.id, name: guilds.name })
    .from(guilds)
    .where(and(inArray(guilds.id, ids), isNull(guilds.leftAt)))
    .orderBy(guilds.name);
}

export interface ServerPulse {
  plan: GuildPlan;
  /** Messages on each of the last 14 UTC days, oldest first, today last. */
  messages: number[];
  lockedDown: boolean;
}

/** What the server list says about each server someone runs, in three reads however many. */
export async function listServerPulse(
  db: Db,
  ids: string[],
  now = new Date(),
): Promise<Map<string, ServerPulse>> {
  if (!ids.length) return new Map();
  const days = Array.from({ length: 14 }, (_, i) =>
    new Date(now.getTime() - (13 - i) * 86_400_000).toISOString().slice(0, 10),
  );
  const [plans, counts, locked] = await Promise.all([
    db
      .select({ guildId: guildPlans.guildId, plan: guildPlans.plan })
      .from(guildPlans)
      .where(inArray(guildPlans.guildId, ids)),
    db
      .select()
      .from(guildActivityDaily)
      .where(
        and(
          inArray(guildActivityDaily.guildId, ids),
          gte(guildActivityDaily.day, days[0] as string),
        ),
      ),
    db
      .select({ guildId: lockdowns.guildId })
      .from(lockdowns)
      .where(and(inArray(lockdowns.guildId, ids), isNull(lockdowns.endedAt))),
  ]);
  const plan = new Map(plans.map((r) => [r.guildId, r.plan]));
  const sent = new Map(counts.map((r) => [`${r.guildId} ${r.day}`, r.messages]));
  const locks = new Set(locked.map((r) => r.guildId));
  return new Map(
    ids.map((id) => [
      id,
      {
        plan: plan.get(id) ?? "free",
        messages: days.map((d) => sent.get(`${id} ${d}`) ?? 0),
        lockedDown: locks.has(id),
      },
    ]),
  );
}

export async function getActiveGuild(db: Db, id: string) {
  const [row] = await db
    .select({ id: guilds.id, name: guilds.name })
    .from(guilds)
    .where(and(eq(guilds.id, id), isNull(guilds.leftAt)));
  return row ?? null;
}

export async function getOverview(db: Db, guildId: string, now = new Date()) {
  const dayAgo = new Date(now.getTime() - 86_400_000);
  const [[cases], [auto], [groups], nextOp, [lockdown], [gate], [watch], [quarantined]] =
    await Promise.all([
      db
        .select({ n: count() })
        .from(modCases)
        .where(and(eq(modCases.guildId, guildId), gte(modCases.createdAt, dayAgo))),
      db
        .select({ n: count() })
        .from(modCases)
        .where(
          and(
            eq(modCases.guildId, guildId),
            gte(modCases.createdAt, dayAgo),
            sql`${modCases.source} <> 'manual'`,
          ),
        ),
      db
        .select({ n: count() })
        .from(lfgPosts)
        .where(and(eq(lfgPosts.guildId, guildId), inArray(lfgPosts.status, ["open", "full"]))),
      db
        .select()
        .from(opsEvents)
        .where(and(eq(opsEvents.guildId, guildId), eq(opsEvents.status, "scheduled")))
        .orderBy(opsEvents.startsAt)
        .limit(1),
      db
        .select()
        .from(lockdowns)
        .where(and(eq(lockdowns.guildId, guildId), isNull(lockdowns.endedAt))),
      db.select().from(gatehouseSettings).where(eq(gatehouseSettings.guildId, guildId)),
      db.select().from(watchSettings).where(eq(watchSettings.guildId, guildId)),
      db
        .select({ n: count() })
        .from(quarantines)
        .where(
          and(
            eq(quarantines.guildId, guildId),
            isNull(quarantines.restoredAt),
            gte(quarantines.createdAt, dayAgo),
          ),
        ),
    ]);
  return {
    modActions24h: cases?.n ?? 0,
    automatic24h: auto?.n ?? 0,
    openGroups: groups?.n ?? 0,
    nextOp: nextOp[0] ?? null,
    activeLockdown: lockdown ?? null,
    gatehouse: gate ?? null,
    watch: watch ?? null,
    quarantines24h: quarantined?.n ?? 0,
  };
}

/** Cases on each of the last `days` UTC days, oldest first, today last. */
export async function casesPerDay(db: Db, guildId: string, days: number, now = new Date()) {
  const first = Math.floor(now.getTime() / 86_400_000) - (days - 1);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${modCases.createdAt}) / 86400)::int`,
      n: count(),
    })
    .from(modCases)
    .where(
      and(eq(modCases.guildId, guildId), gte(modCases.createdAt, new Date(first * 86_400_000))),
    )
    .groupBy(sql`1`);
  const byDay = new Map(rows.map((r) => [r.day, r.n]));
  return Array.from({ length: days }, (_, i) => byDay.get(first + i) ?? 0);
}

/** The newest cases, of one action when `action` is given. */
export async function listRecentCases(db: Db, guildId: string, limit = 25, action?: CaseAction) {
  return db
    .select()
    .from(modCases)
    .where(and(eq(modCases.guildId, guildId), action ? eq(modCases.action, action) : undefined))
    .orderBy(desc(modCases.caseNumber))
    .limit(limit);
}
