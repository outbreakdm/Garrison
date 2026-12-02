import { and, count, desc, eq, gte, ilike, inArray, max, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  aiUsage,
  botVotes,
  dashboardActions,
  guilds,
  linkedAccounts,
  type StaffAuditRow,
  settingsChanges,
  staffAudit,
  supplyGrants,
  voters,
  webSessions,
} from "../schema";

/** Staff support tools (docs/ROADMAP.md S2 onward). Read and written by the dashboard. */

export type StaffTargetKind = "guild" | "user" | "error" | "page";

export interface StaffAuditInput {
  staffId: string;
  staffName: string;
  action: string;
  targetKind: StaffTargetKind;
  targetId?: string | null;
  detail?: string | null;
}

/** Note what a staff member looked at or did. Never throws: the page still works without it. */
export async function recordStaffAudit(db: Db, row: StaffAuditInput): Promise<void> {
  await db
    .insert(staffAudit)
    .values({
      staffId: row.staffId,
      staffName: row.staffName.slice(0, 100),
      action: row.action.slice(0, 40),
      targetKind: row.targetKind,
      targetId: row.targetId?.slice(0, 64) ?? null,
      detail: row.detail?.slice(0, 1000) ?? null,
    })
    .catch(() => {});
}

/** The audit, newest first: everything, or about one server, user or error. */
export function listStaffAudit(
  db: Db,
  filter: { targetKind?: StaffTargetKind; targetId?: string; writesOnly?: boolean } = {},
  limit = 100,
): Promise<StaffAuditRow[]> {
  return db
    .select()
    .from(staffAudit)
    .where(
      and(
        filter.targetKind ? eq(staffAudit.targetKind, filter.targetKind) : undefined,
        filter.targetId ? eq(staffAudit.targetId, filter.targetId) : undefined,
        filter.writesOnly ? sql`${staffAudit.action} <> 'view'` : undefined,
      ),
    )
    .orderBy(desc(staffAudit.createdAt))
    .limit(limit);
}

export interface StaffServerRow {
  id: string;
  name: string;
  joinedAt: Date;
  leftAt: Date | null;
}

/** Servers Garrison knows by exact ID or by name (part of it, any case), present ones first. */
export async function findServers(db: Db, query: string, limit = 25): Promise<StaffServerRow[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db
    .select({ id: guilds.id, name: guilds.name, joinedAt: guilds.joinedAt, leftAt: guilds.leftAt })
    .from(guilds)
    .where(or(eq(guilds.id, q), ilike(guilds.name, pattern)))
    .orderBy(sql`${guilds.leftAt} IS NOT NULL`, guilds.name)
    .limit(limit);
}

/** One server Garrison knows (or knew: `leftAt` set), or null. */
export async function getStaffServer(db: Db, guildId: string): Promise<StaffServerRow | null> {
  const [row] = await db
    .select({ id: guilds.id, name: guilds.name, joinedAt: guilds.joinedAt, leftAt: guilds.leftAt })
    .from(guilds)
    .where(eq(guilds.id, guildId));
  return row ?? null;
}

/** Staff stop a request stuck waiting or running. False when it already finished. */
export async function staffCancelAction(db: Db, actorId: string, actionId: string) {
  const rows = (await db.execute(
    sql`select staff_cancel_action(${actorId}, ${actionId}::uuid) as cancelled`,
  )) as unknown as { cancelled: boolean }[] | { rows: { cancelled: boolean }[] };
  const row = Array.isArray(rows) ? rows[0] : rows.rows[0];
  return Boolean(row?.cancelled);
}

/**
 * Staff send a failed request again, as it was: the same kind, payload and requester (the bot
 * checks that person's access again, as for any request). Null if it isn't a failed request.
 */
export async function staffRetryAction(db: Db, guildId: string, actionId: string) {
  const [old] = await db
    .select()
    .from(dashboardActions)
    .where(
      and(
        eq(dashboardActions.guildId, guildId),
        eq(dashboardActions.id, actionId),
        inArray(dashboardActions.status, ["failed"]),
      ),
    );
  if (!old || old.kind.startsWith("staff_")) return null;
  const [copy] = await db
    .insert(dashboardActions)
    .values({
      guildId,
      kind: old.kind,
      payload: old.payload,
      requestedById: old.requestedById,
      requestedByName: old.requestedByName,
    })
    .returning({ id: dashboardActions.id });
  return copy?.id ?? null;
}

// --- S3: people, AI spend and supplies ------------------------------------------------------

/** Staff give a server AI supplies (1 to 1,000, 30 days). The database checks staff again. */
export async function staffGrantSupplies(db: Db, actorId: string, guildId: string, amount: number) {
  const rows = (await db.execute(
    sql`select staff_grant_supplies(${actorId}, ${guildId}, ${amount}::int) as id`,
  )) as unknown as { id: string }[] | { rows: { id: string }[] };
  const row = Array.isArray(rows) ? rows[0] : rows.rows[0];
  return row?.id ?? null;
}

/** Every supply grant a server has: packs bought, votes and staff gifts, newest first. */
export function listSupplyGrants(db: Db, guildId: string, limit = 30) {
  return db
    .select({
      id: supplyGrants.id,
      pack: supplyGrants.pack,
      supplies: supplyGrants.supplies,
      used: supplyGrants.used,
      amountCents: supplyGrants.amountCents,
      boughtBy: supplyGrants.boughtBy,
      createdAt: supplyGrants.createdAt,
      expiresAt: supplyGrants.expiresAt,
      revokedAt: supplyGrants.revokedAt,
    })
    .from(supplyGrants)
    .where(eq(supplyGrants.guildId, guildId))
    .orderBy(desc(supplyGrants.createdAt))
    .limit(limit);
}

/** The servers that spent the most on the AI assistant since `since`, with their names. */
export async function topAiSpenders(db: Db, since: Date, limit = 10) {
  const rows = await db
    .select({
      guildId: aiUsage.guildId,
      name: max(guilds.name),
      micros: sql<number>`coalesce(sum(${aiUsage.costMicros}), 0)::bigint`,
      calls: count(),
      supplies: sql<number>`coalesce(sum(${aiUsage.supplies}), 0)::int`,
    })
    .from(aiUsage)
    .leftJoin(guilds, eq(guilds.id, aiUsage.guildId))
    .where(gte(aiUsage.createdAt, since))
    .groupBy(aiUsage.guildId)
    .orderBy(desc(sql`3`))
    .limit(limit);
  return rows.map((r) => ({
    guildId: r.guildId,
    name: r.name ?? r.guildId,
    dollars: Number(r.micros) / 1e6,
    calls: Number(r.calls),
    supplies: Number(r.supplies),
  }));
}

/**
 * What Garrison holds about one person, for support: dashboard sign-ins (no token hashes),
 * linked game accounts (names only), votes, and the servers they changed or asked the bot
 * something in from the dashboard. Nothing they wrote in a server.
 */
export async function getStaffPerson(db: Db, userId: string, now = new Date()) {
  const [sessions, linked, votes, voter, requests, changes] = await Promise.all([
    db
      .select({
        username: webSessions.username,
        createdAt: webSessions.createdAt,
        lastSeenAt: webSessions.lastSeenAt,
        expiresAt: webSessions.expiresAt,
        revokedAt: webSessions.revokedAt,
      })
      .from(webSessions)
      .where(eq(webSessions.userId, userId))
      .orderBy(desc(webSessions.lastSeenAt))
      .limit(20),
    db
      .select({
        provider: linkedAccounts.provider,
        displayName: linkedAccounts.displayName,
        verified: linkedAccounts.verified,
      })
      .from(linkedAccounts)
      .where(eq(linkedAccounts.userId, userId))
      .limit(50),
    db
      .select({
        site: botVotes.site,
        guildId: botVotes.guildId,
        votedAt: botVotes.votedAt,
        rewardGuildId: botVotes.rewardGuildId,
        rewardAmount: botVotes.rewardAmount,
        rewardSupplies: botVotes.rewardSupplies,
      })
      .from(botVotes)
      .where(eq(botVotes.userId, userId))
      .orderBy(desc(botVotes.votedAt))
      .limit(20),
    db.select().from(voters).where(eq(voters.userId, userId)),
    db
      .select({
        guildId: dashboardActions.guildId,
        n: count(),
        lastAt: max(dashboardActions.createdAt),
        name: max(dashboardActions.requestedByName),
      })
      .from(dashboardActions)
      .where(eq(dashboardActions.requestedById, userId))
      .groupBy(dashboardActions.guildId),
    db
      .select({
        guildId: settingsChanges.guildId,
        n: count(),
        lastAt: max(settingsChanges.createdAt),
        name: max(settingsChanges.username),
      })
      .from(settingsChanges)
      .where(eq(settingsChanges.userId, userId))
      .groupBy(settingsChanges.guildId),
  ]);

  // One row per server they acted in, from either list, the most recent first.
  const servers = new Map<
    string,
    { guildId: string; requests: number; changes: number; lastAt: Date }
  >();
  for (const r of requests) {
    servers.set(r.guildId, {
      guildId: r.guildId,
      requests: Number(r.n),
      changes: 0,
      lastAt: new Date(r.lastAt ?? 0),
    });
  }
  for (const c of changes) {
    const at = new Date(c.lastAt ?? 0);
    const row = servers.get(c.guildId);
    if (row) {
      row.changes = Number(c.n);
      if (at > row.lastAt) row.lastAt = at;
    } else
      servers.set(c.guildId, { guildId: c.guildId, requests: 0, changes: Number(c.n), lastAt: at });
  }
  const ids = [...servers.keys()];
  const names = ids.length
    ? await db
        .select({ id: guilds.id, name: guilds.name, leftAt: guilds.leftAt })
        .from(guilds)
        .where(inArray(guilds.id, ids))
    : [];
  const byId = new Map(names.map((g) => [g.id, g]));
  const username =
    sessions[0]?.username ??
    changes.find((c) => c.name)?.name ??
    requests.find((r) => r.name)?.name ??
    null;

  return {
    username,
    sessions: sessions.map((x) => ({
      ...x,
      live: !x.revokedAt && x.expiresAt > now,
    })),
    linked,
    votes,
    voter: voter[0] ?? null,
    servers: [...servers.values()]
      .map((x) => ({
        ...x,
        name: byId.get(x.guildId)?.name ?? x.guildId,
        left: Boolean(byId.get(x.guildId)?.leftAt),
      }))
      .sort((a, b) => b.lastAt.getTime() - a.lastAt.getTime())
      .slice(0, 50),
  };
}
