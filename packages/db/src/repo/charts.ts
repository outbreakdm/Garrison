import { and, count, desc, eq, gt, gte, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { economyLedger, giveawayEntries, giveaways, starboardPosts, suggestions } from "../schema";

/**
 * What the module pages chart: a count for each of the last `days` UTC days, oldest first,
 * today last, with a 0 for a quiet day.
 */
const DAY = 86_400_000;
const firstDay = (days: number, now: Date) => Math.floor(now.getTime() / DAY) - (days - 1);

function fill<T>(days: number, first: number, rows: (T & { day: number })[], none: T): T[] {
  const byDay = new Map(rows.map((r) => [Number(r.day), r]));
  return Array.from({ length: days }, (_, i) => byDay.get(first + i) ?? none);
}

/** Giveaway entries by the day they came in, for giveaways still on record. */
export async function giveawayEntriesPerDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<number[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${giveawayEntries.enteredAt}) / 86400)::int`,
      n: count(),
    })
    .from(giveawayEntries)
    .innerJoin(giveaways, eq(giveaways.id, giveawayEntries.giveawayId))
    .where(
      and(eq(giveaways.guildId, guildId), gte(giveawayEntries.enteredAt, new Date(first * DAY))),
    )
    .groupBy(sql`1`);
  return fill(days, first, rows, { n: 0 }).map((r) => r.n);
}

/** Ways members earn. Staff giving coins and members paying each other aren't earning. */
const EARNED = ["chat", "voice", "daily", "level", "vote"];

/** Coins earned by taking part and spent in the shop (less what was refunded that day). */
export async function coinsPerDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<{ earned: number; spent: number }[]> {
  const first = firstDay(days, now);
  const amount = economyLedger.amount;
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${economyLedger.at}) / 86400)::int`,
      earned: sql<string>`coalesce(sum(${amount}) filter (where ${inArray(economyLedger.source, EARNED)}), 0)`,
      spent: sql<string>`coalesce(-sum(${amount}) filter (where ${economyLedger.source} in ('buy', 'refund')), 0)`,
    })
    .from(economyLedger)
    .where(and(eq(economyLedger.guildId, guildId), gte(economyLedger.at, new Date(first * DAY))))
    .groupBy(sql`1`);
  return fill(
    days,
    first,
    rows.map((r) => ({
      day: r.day,
      earned: Number(r.earned),
      // A refund for something bought on an earlier day would leave this below zero.
      spent: Math.max(0, Number(r.spent)),
    })),
    { earned: 0, spent: 0 },
  ).map(({ earned, spent }) => ({ earned, spent }));
}

/** Messages that reached the starboard, by day, with the stars they hold now. */
export async function starredPerDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<{ posts: number; stars: number }[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${starboardPosts.createdAt}) / 86400)::int`,
      posts: count(),
      stars: sql<number>`coalesce(sum(${starboardPosts.stars}), 0)::int`,
    })
    .from(starboardPosts)
    .where(
      and(
        eq(starboardPosts.guildId, guildId),
        gte(starboardPosts.createdAt, new Date(first * DAY)),
      ),
    )
    .groupBy(sql`1`);
  return fill(days, first, rows, { posts: 0, stars: 0 }).map(({ posts, stars }) => ({
    posts,
    stars,
  }));
}

/** The open and planned suggestions with the most votes for them. */
export async function topSuggestions(db: Db, guildId: string, limit = 5) {
  return db
    .select({
      id: suggestions.id,
      number: suggestions.number,
      text: suggestions.text,
      up: suggestions.up,
      down: suggestions.down,
    })
    .from(suggestions)
    .where(
      and(
        eq(suggestions.guildId, guildId),
        inArray(suggestions.status, ["open", "planned"]),
        or(gt(suggestions.up, 0), gt(suggestions.down, 0)),
      ),
    )
    .orderBy(desc(suggestions.up), suggestions.down, desc(suggestions.number))
    .limit(limit);
}
