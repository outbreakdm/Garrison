import { and, asc, eq, inArray, isNull, notInArray, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  barracksSettings,
  guilds,
  type LinkedAccount,
  linkedAccounts,
  rosterShares,
} from "../schema";

/**
 * A removed link keeps only its account ID and dates (re-linking brings it back): the name
 * and details shown on rosters and rank cards are wiped when it's removed. The ID stays so linking again isn't a new link (workflows pay for
 * those once); "Erase your data" deletes the row (account.ts eraseMyData).
 */
const FORGET = () => ({ removedAt: new Date(), displayName: "", details: {} });

export interface LinkInput {
  userId: string;
  provider: string;
  accountId: string;
  displayName: string;
  verified: boolean;
  source: LinkedAccount["source"];
  details?: Record<string, unknown>;
}

/** Add or refresh a link. Re-linking a removed account brings it back. */
/**
 * Add or update a link. One that comes without stats (a Discord connection: Steam, Riot) keeps
 * the stats the bot looked up and when it did, so signing in again doesn't wipe them (and the
 * roles that follow them); a new one is due for its first lookup straight away.
 */
export async function upsertLink(db: Db, input: LinkInput) {
  const now = new Date();
  const hasStats = Object.keys(input.details ?? {}).length > 0;
  const [row] = await db
    .insert(linkedAccounts)
    .values({ ...input, details: input.details ?? {}, refreshedAt: hasStats ? now : new Date(0) })
    .onConflictDoUpdate({
      target: [linkedAccounts.userId, linkedAccounts.provider, linkedAccounts.accountId],
      set: {
        displayName: input.displayName,
        verified: input.verified,
        source: input.source,
        details: hasStats ? (input.details ?? {}) : sql`${linkedAccounts.details}`,
        refreshedAt: hasStats ? now : sql`${linkedAccounts.refreshedAt}`,
        removedAt: null,
      },
    })
    .returning();
  if (!row) throw new Error("Link upsert returned no row");
  return row;
}

/**
 * Replace everything a member linked from one source (e.g. Discord Connections)
 * with the current list: new ones are added, ones no longer present are removed.
 */
export async function syncLinksFromSource(
  db: Db,
  userId: string,
  source: LinkedAccount["source"],
  providers: string[],
  links: LinkInput[],
  /** Only links whose account ID starts with this are replaced (one WoW version and region). */
  opts: { accountPrefix?: string } = {},
) {
  for (const link of links) await upsertLink(db, link);
  const keep = links.map((l) => `${l.provider}:${l.accountId}`);
  const current = await db
    .select()
    .from(linkedAccounts)
    .where(
      and(
        eq(linkedAccounts.userId, userId),
        eq(linkedAccounts.source, source),
        isNull(linkedAccounts.removedAt),
      ),
    );
  const stale = current.filter(
    (c) =>
      providers.includes(c.provider) &&
      (!opts.accountPrefix || c.accountId.startsWith(opts.accountPrefix)) &&
      !keep.includes(`${c.provider}:${c.accountId}`),
  );
  if (stale.length) {
    await db
      .update(linkedAccounts)
      .set(FORGET())
      .where(
        inArray(
          linkedAccounts.id,
          stale.map((s) => s.id),
        ),
      );
  }
  return { added: links.length, removed: stale.length };
}

export async function listLinks(db: Db, userId: string) {
  return db
    .select()
    .from(linkedAccounts)
    .where(and(eq(linkedAccounts.userId, userId), isNull(linkedAccounts.removedAt)))
    .orderBy(asc(linkedAccounts.provider), asc(linkedAccounts.displayName));
}

/** Remove one link, only if it belongs to `userId`. */
export async function removeLink(db: Db, userId: string, linkId: string) {
  const [row] = await db
    .update(linkedAccounts)
    .set(FORGET())
    .where(
      and(
        eq(linkedAccounts.id, linkId),
        eq(linkedAccounts.userId, userId),
        isNull(linkedAccounts.removedAt),
      ),
    )
    .returning();
  return row ?? null;
}

/**
 * Remove a member's links for one provider: all of them, or only those whose account ID starts
 * with `accountPrefix` (one WoW version and region).
 */
export async function removeProviderLinks(
  db: Db,
  userId: string,
  provider: string,
  accountPrefix = "",
) {
  const rows = await db
    .update(linkedAccounts)
    .set(FORGET())
    .where(
      and(
        eq(linkedAccounts.userId, userId),
        eq(linkedAccounts.provider, provider),
        sql`starts_with(${linkedAccounts.accountId}, ${accountPrefix})`,
        isNull(linkedAccounts.removedAt),
      ),
    )
    .returning({ id: linkedAccounts.id });
  return rows.length;
}

export async function updateLinkDetails(db: Db, linkId: string, details: Record<string, unknown>) {
  await db
    .update(linkedAccounts)
    .set({ details, refreshedAt: new Date() })
    .where(eq(linkedAccounts.id, linkId));
}

export async function setRosterShare(
  db: Db,
  guildId: string,
  userId: string,
  username: string,
  shared: boolean,
) {
  if (shared) {
    await db
      .insert(rosterShares)
      .values({ guildId, userId, username })
      .onConflictDoUpdate({
        target: [rosterShares.guildId, rosterShares.userId],
        set: { username, sharedAt: new Date(), removedAt: null },
      });
  } else {
    await db
      .update(rosterShares)
      .set({ removedAt: new Date() })
      .where(
        and(
          eq(rosterShares.guildId, guildId),
          eq(rosterShares.userId, userId),
          isNull(rosterShares.removedAt),
        ),
      );
  }
}

/**
 * Turn sharing on from the website, through a function (migration 0116): its login can't write
 * shares itself. The caller has checked they're a member. False: Garrison isn't in that server.
 */
export async function shareFromWebsite(db: Db, guildId: string, userId: string, username: string) {
  const res = (await db.execute(
    sql`SELECT public.account_share_links(${guildId}, ${userId}, ${username}) AS ok`,
  )) as unknown as { ok: boolean }[] | { rows: { ok: boolean }[] };
  return (Array.isArray(res) ? res : res.rows)[0]?.ok === true;
}

/** Servers a member shares their links with, for their account page. */
export async function listSharesForUser(db: Db, userId: string) {
  return db
    .select({
      guildId: rosterShares.guildId,
      guildName: guilds.name,
      sharedAt: rosterShares.sharedAt,
    })
    .from(rosterShares)
    .innerJoin(guilds, eq(guilds.id, rosterShares.guildId))
    .where(and(eq(rosterShares.userId, userId), isNull(rosterShares.removedAt)))
    .orderBy(asc(guilds.name));
}

/** A server's roster: members who chose to share, with their current links, optionally for one provider. */
export async function getRoster(db: Db, guildId: string, provider?: string) {
  const shares = await db
    .select()
    .from(rosterShares)
    .where(and(eq(rosterShares.guildId, guildId), isNull(rosterShares.removedAt)));
  if (!shares.length) return [];
  const conditions = [
    inArray(
      linkedAccounts.userId,
      shares.map((s) => s.userId),
    ),
    isNull(linkedAccounts.removedAt),
  ];
  if (provider) conditions.push(eq(linkedAccounts.provider, provider));
  const links = await db
    .select()
    .from(linkedAccounts)
    .where(and(...conditions))
    .orderBy(asc(linkedAccounts.provider));
  return shares
    .map((s) => ({
      userId: s.userId,
      username: s.username,
      links: links.filter((l) => l.userId === s.userId),
    }))
    .filter((m) => m.links.length > 0)
    .sort((a, b) => a.username.localeCompare(b.username));
}

/** Links due a refresh, oldest first. */
/**
 * The links of one provider whose stats are oldest. Claimed names (OSRS, RS3) by default;
 * `verified: true` for Discord connections whose stats Garrison looks up (Steam, Riot).
 */
export async function listLinksToRefresh(
  db: Db,
  provider: string,
  olderThan: Date,
  limit = 20,
  opts: { verified?: boolean } = {},
) {
  return db
    .select()
    .from(linkedAccounts)
    .where(
      and(
        eq(linkedAccounts.provider, provider),
        isNull(linkedAccounts.removedAt),
        opts.verified
          ? eq(linkedAccounts.source, "discord")
          : notInArray(linkedAccounts.source, ["discord"]),
      ),
    )
    .orderBy(asc(linkedAccounts.refreshedAt))
    .limit(limit)
    .then((rows) => rows.filter((r) => r.refreshedAt < olderThan));
}

/** A member's links, only if they share them with this server's roster. */
export async function getSharedLinks(db: Db, guildId: string, userId: string) {
  const [share] = await db
    .select({ userId: rosterShares.userId })
    .from(rosterShares)
    .where(
      and(
        eq(rosterShares.guildId, guildId),
        eq(rosterShares.userId, userId),
        isNull(rosterShares.removedAt),
      ),
    );
  if (!share) return [];
  return db
    .select()
    .from(linkedAccounts)
    .where(and(eq(linkedAccounts.userId, userId), isNull(linkedAccounts.removedAt)))
    .orderBy(asc(linkedAccounts.provider));
}

export async function getStatRoles(db: Db, guildId: string) {
  const [row] = await db
    .select({ statRoles: barracksSettings.statRoles })
    .from(barracksSettings)
    .where(eq(barracksSettings.guildId, guildId));
  return row?.statRoles ?? [];
}

/** Servers with stat-role rules, for the bot's sweep. */
export async function listStatRoleGuilds(db: Db) {
  return db
    .select({ guildId: barracksSettings.guildId, statRoles: barracksSettings.statRoles })
    .from(barracksSettings)
    .where(sql`jsonb_array_length(${barracksSettings.statRoles}) > 0`);
}

/** Members sharing with this server, and their shared accounts' stats. */
export async function listSharedStats(db: Db, guildId: string, limit = 500) {
  const rows = await db
    .select({
      userId: rosterShares.userId,
      provider: linkedAccounts.provider,
      details: linkedAccounts.details,
    })
    .from(rosterShares)
    .innerJoin(
      linkedAccounts,
      and(eq(linkedAccounts.userId, rosterShares.userId), isNull(linkedAccounts.removedAt)),
    )
    .where(and(eq(rosterShares.guildId, guildId), isNull(rosterShares.removedAt)))
    .limit(limit * 10);
  const byUser = new Map<string, { provider: string; details: Record<string, unknown> }[]>();
  for (const r of rows) byUser.set(r.userId, [...(byUser.get(r.userId) ?? []), r]);
  return [...byUser.entries()].slice(0, limit).map(([userId, links]) => ({ userId, links }));
}
