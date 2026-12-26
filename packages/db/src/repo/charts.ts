import { and, count, desc, eq, gt, gte, inArray, isNull, ne, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  applications,
  economyLedger,
  giveawayEntries,
  giveaways,
  ledgerEvents,
  memberActivityDaily,
  modCases,
  opsEvents,
  opsSignups,
  starboardPosts,
  suggestions,
} from "../schema";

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

/**
 * Coins earned by taking part and spent in the shop (less what was refunded that day), by the
 * whole server or by one member.
 */
export async function coinsPerDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
  userId?: string,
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
    .where(
      and(
        eq(economyLedger.guildId, guildId),
        gte(economyLedger.at, new Date(first * DAY)),
        userId ? eq(economyLedger.userId, userId) : undefined,
      ),
    )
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

export type CasesDay = Partial<Record<(typeof modCases.$inferSelect)["action"], number>>;

/** Moderation cases by day, counted by what was done: { warn: 3, ban: 1 }. */
export async function casesByDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<CasesDay[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${modCases.createdAt}) / 86400)::int`,
      action: modCases.action,
      n: count(),
    })
    .from(modCases)
    .where(and(eq(modCases.guildId, guildId), gte(modCases.createdAt, new Date(first * DAY))))
    .groupBy(sql`1`, modCases.action);
  const out: CasesDay[] = Array.from({ length: days }, () => ({}));
  for (const r of rows) {
    const day = out[Number(r.day) - first];
    if (day) day[r.action] = r.n;
  }
  return out;
}

/** Every case on record, by what was done. */
export async function caseTotals(db: Db, guildId: string): Promise<CasesDay> {
  const rows = await db
    .select({ action: modCases.action, n: count() })
    .from(modCases)
    .where(eq(modCases.guildId, guildId))
    .groupBy(modCases.action);
  return Object.fromEntries(rows.map((r) => [r.action, r.n]));
}

/** Logged events by day, counted by type: { member_join: 4, message_delete: 2 }. */
export async function ledgerByDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<Record<string, number>[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${ledgerEvents.createdAt}) / 86400)::int`,
      type: ledgerEvents.type,
      n: count(),
    })
    .from(ledgerEvents)
    .where(
      and(eq(ledgerEvents.guildId, guildId), gte(ledgerEvents.createdAt, new Date(first * DAY))),
    )
    .groupBy(sql`1`, ledgerEvents.type);
  const out: Record<string, number>[] = Array.from({ length: days }, () => ({}));
  for (const r of rows) {
    const day = out[Number(r.day) - first];
    if (day) day[r.type] = r.n;
  }
  return out;
}

/**
 * The latest raids by start time, soonest-to-run last, with the spots each has and how many
 * are taken: seated in a simple raid, coming or late in an organized one. Canceled ones are out.
 */
export async function raidFill(db: Db, guildId: string, limit: number) {
  const raids = await db
    .select({
      id: opsEvents.id,
      title: opsEvents.title,
      startsAt: opsEvents.startsAt,
      timezone: opsEvents.timezone,
      slots: opsEvents.slots,
      style: opsEvents.style,
    })
    .from(opsEvents)
    .where(and(eq(opsEvents.guildId, guildId), ne(opsEvents.status, "cancelled")))
    .orderBy(desc(opsEvents.startsAt))
    .limit(limit);
  if (!raids.length) return [];
  const taken = await db
    .select({
      id: opsSignups.eventId,
      seated: sql<number>`count(*) filter (where not ${opsSignups.bench})::int`,
      coming: sql<number>`count(*) filter (where ${opsSignups.availability} in ('coming', 'late'))::int`,
    })
    .from(opsSignups)
    .where(
      and(
        inArray(
          opsSignups.eventId,
          raids.map((r) => r.id),
        ),
        isNull(opsSignups.leftAt),
      ),
    )
    .groupBy(opsSignups.eventId);
  const by = new Map(taken.map((t) => [t.id, t]));
  return raids.reverse().map(({ slots, style, ...r }) => ({
    ...r,
    spots: slots.reduce((n, s) => n + s.count, 0),
    signed: (style === "organized" ? by.get(r.id)?.coming : by.get(r.id)?.seated) ?? 0,
  }));
}

/** Applications by the day they were sent, for the last `days` days. */
export async function applicationsPerDay(
  db: Db,
  guildId: string,
  days: number,
  now = new Date(),
): Promise<number[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`floor(extract(epoch from ${applications.createdAt}) / 86400)::int`,
      n: count(),
    })
    .from(applications)
    .where(
      and(eq(applications.guildId, guildId), gte(applications.createdAt, new Date(first * DAY))),
    )
    .groupBy(sql`1`);
  return fill(days, first, rows, { n: 0 }).map((r) => r.n);
}

/** Every application on record, by where it stands. */
export async function applicationCounts(db: Db, guildId: string) {
  const rows = await db
    .select({ status: applications.status, n: count() })
    .from(applications)
    .where(eq(applications.guildId, guildId))
    .groupBy(applications.status);
  const of = (s: string) => rows.find((r) => r.status === s)?.n ?? 0;
  return { waiting: of("waiting"), accepted: of("accepted"), declined: of("declined") };
}

/** One member's own messages by day, for their page. Kept 35 days, so ask for 30. */
export async function memberMessagesPerDay(
  db: Db,
  guildId: string,
  userId: string,
  days: number,
  now = new Date(),
): Promise<number[]> {
  const first = firstDay(days, now);
  const rows = await db
    .select({
      day: sql<number>`(${memberActivityDaily.day} - date '1970-01-01')::int`,
      n: memberActivityDaily.messages,
    })
    .from(memberActivityDaily)
    .where(
      and(
        eq(memberActivityDaily.guildId, guildId),
        eq(memberActivityDaily.userId, userId),
        gte(memberActivityDaily.day, new Date(first * DAY).toISOString().slice(0, 10)),
      ),
    );
  return fill(days, first, rows, { n: 0 }).map((r) => r.n);
}
