import { and, count, eq, gte, isNotNull, lt, type SQL, sql } from "drizzle-orm";
import type { Db } from "../client";
import { ticketMessages, tickets } from "../schema";

/**
 * Ticket analytics for the dashboard: how many came in, how fast staff answered, how they
 * ended, by day and (Pro) by hour of the week and by staff member. Everything is read from
 * the tickets the server still keeps, so a range reaches back as far as its plan keeps
 * closed tickets. Days and hours are in the server's own time zone.
 */

export interface TicketWindow {
  since: Date;
  until: Date;
  /** Only this topic ("ticket type"). */
  topicId?: string | null;
}

/** One window's numbers. Times are minutes; null where nothing qualified. */
export interface TicketPeriod {
  opened: number;
  /** Median minutes to the first staff reply, tickets opened in the window. */
  firstResponse: number | null;
  /** Share answered within the goal, of those answered or still waiting past it. */
  withinTarget: number | null;
  /** Median minutes from opening to someone on staff taking it. */
  claim: number | null;
  closed: number;
  /** Median minutes from opening to closing, tickets closed in the window. */
  resolution: number | null;
  /** Of tickets closed in the window: */
  oneReply: number;
  noReply: number;
  reopened: number;
  rated: number;
  rating: number | null;
  messages: number | null;
  staffMessages: number | null;
  memberMessages: number | null;
}

export interface TicketDay {
  /** YYYY-MM-DD in the server's time zone (the first day, for weeks). */
  key: string;
  opened: number;
  closed: number;
  /** Opened that day and not closed yet. */
  stillOpen: number;
}

export interface TicketOpenNow {
  open: number;
  waitingOnTeam: number;
  onHold: number;
  /** Median minutes the open tickets have been open. */
  backlogAge: number | null;
}

export interface TicketStaffRow {
  id: string;
  name: string;
  /** Messages they wrote in tickets in the window. */
  replies: number;
  /** Tickets they wrote in. */
  tickets: number;
  /** Tickets opened in the window that they hold the claim on. */
  claimed: number;
  /** Tickets they closed in the window. */
  closed: number;
  /** Median minutes to a first reply, on the tickets they claimed. */
  firstResponse: number | null;
  rating: number | null;
  rated: number;
}

const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const int = (v: unknown) => Number(v ?? 0);

/** Minutes between two timestamp columns, for medians. */
const minutesBetween = (later: SQL, earlier: SQL) =>
  sql`extract(epoch FROM ${later} - ${earlier}) / 60`;

function scope(guildId: string, topicId?: string | null) {
  return [eq(tickets.guildId, guildId), topicId ? eq(tickets.topicId, topicId) : undefined];
}

/** The numbers for one window: opened in it (volume, speed) and closed in it (outcomes). */
export async function ticketPeriod(
  db: Db,
  guildId: string,
  w: TicketWindow,
  targetMinutes: number,
): Promise<TicketPeriod> {
  const opened = and(
    ...scope(guildId, w.topicId),
    gte(tickets.openedAt, w.since),
    lt(tickets.openedAt, w.until),
  );
  const closed = and(
    ...scope(guildId, w.topicId),
    eq(tickets.status, "closed"),
    gte(tickets.closedAt, w.since),
    lt(tickets.closedAt, w.until),
  );
  const firstReply = minutesBetween(sql`${tickets.firstResponseAt}`, sql`${tickets.openedAt}`);
  const [[a], [b]] = await Promise.all([
    db
      .select({
        opened: count(),
        firstResponse: sql<
          number | null
        >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${firstReply}) FILTER (WHERE ${tickets.firstResponseAt} IS NOT NULL)`,
        within: sql<number>`count(*) FILTER (WHERE ${tickets.firstResponseAt} IS NOT NULL AND ${firstReply} <= ${targetMinutes})::int`,
        // Answered, or still open and waiting past the goal: both count against it.
        judged: sql<number>`count(*) FILTER (WHERE ${tickets.firstResponseAt} IS NOT NULL OR (${tickets.status} = 'open' AND ${minutesBetween(sql`now()`, sql`${tickets.openedAt}`)} > ${targetMinutes}))::int`,
        claim: sql<
          number | null
        >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${minutesBetween(sql`${tickets.firstClaimedAt}`, sql`${tickets.openedAt}`)}) FILTER (WHERE ${tickets.firstClaimedAt} IS NOT NULL)`,
      })
      .from(tickets)
      .where(opened),
    db
      .select({
        closed: count(),
        resolution: sql<
          number | null
        >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${minutesBetween(sql`${tickets.closedAt}`, sql`${tickets.openedAt}`)})`,
        oneReply: sql<number>`count(*) FILTER (WHERE ${tickets.staffMessages} = 1)::int`,
        noReply: sql<number>`count(*) FILTER (WHERE ${tickets.staffMessages} = 0)::int`,
        reopened: sql<number>`count(*) FILTER (WHERE ${tickets.reopenCount} > 0)::int`,
        rated: sql<number>`count(${tickets.rating})::int`,
        rating: sql<number | null>`avg(${tickets.rating})`,
        messages: sql<number | null>`avg(${tickets.messageCount})`,
        staffMessages: sql<number | null>`avg(${tickets.staffMessages})`,
        memberMessages: sql<number | null>`avg(${tickets.memberMessages})`,
      })
      .from(tickets)
      .where(closed),
  ]);
  const judged = int(a?.judged);
  return {
    opened: int(a?.opened),
    firstResponse: num(a?.firstResponse),
    withinTarget: judged ? int(a?.within) / judged : null,
    claim: num(a?.claim),
    closed: int(b?.closed),
    resolution: num(b?.resolution),
    oneReply: int(b?.oneReply),
    noReply: int(b?.noReply),
    reopened: int(b?.reopened),
    rated: int(b?.rated),
    rating: num(b?.rating),
    messages: num(b?.messages),
    staffMessages: num(b?.staffMessages),
    memberMessages: num(b?.memberMessages),
  };
}

/** The open tickets right now: how many, who they wait on, and how old the backlog is. */
export async function ticketOpenNow(
  db: Db,
  guildId: string,
  topicId?: string | null,
): Promise<TicketOpenNow> {
  const [row] = await db
    .select({
      open: count(),
      waitingOnTeam: sql<number>`count(*) FILTER (WHERE ${tickets.heldAt} IS NULL AND ${tickets.lastFrom} IS DISTINCT FROM 'staff')::int`,
      onHold: sql<number>`count(*) FILTER (WHERE ${tickets.heldAt} IS NOT NULL)::int`,
      backlogAge: sql<
        number | null
      >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${minutesBetween(sql`now()`, sql`${tickets.openedAt}`)})`,
    })
    .from(tickets)
    .where(and(...scope(guildId, topicId), eq(tickets.status, "open")));
  return {
    open: int(row?.open),
    waitingOnTeam: int(row?.waitingOnTeam),
    onHold: int(row?.onHold),
    backlogAge: num(row?.backlogAge),
  };
}

/**
 * Tickets opened, closed, and opened-and-still-open, per day (or per week, `week`) in the
 * server's time zone. Days with none are filled in by the caller, which knows the range.
 */
export async function ticketDays(
  db: Db,
  guildId: string,
  w: TicketWindow,
  tz: string,
  week = false,
): Promise<Map<string, Omit<TicketDay, "key">>> {
  const unit = week ? "week" : "day";
  const bucket = (col: SQL) =>
    sql<string>`to_char(date_trunc(${unit}, ${col} AT TIME ZONE ${tz}), 'YYYY-MM-DD')`;
  const [opened, closed] = await Promise.all([
    db
      .select({
        key: bucket(sql`${tickets.openedAt}`),
        n: count(),
        open: sql<number>`count(*) FILTER (WHERE ${tickets.status} = 'open')::int`,
      })
      .from(tickets)
      .where(
        and(
          ...scope(guildId, w.topicId),
          gte(tickets.openedAt, w.since),
          lt(tickets.openedAt, w.until),
        ),
      )
      .groupBy(sql`1`),
    db
      .select({ key: bucket(sql`${tickets.closedAt}`), n: count() })
      .from(tickets)
      .where(
        and(
          ...scope(guildId, w.topicId),
          eq(tickets.status, "closed"),
          gte(tickets.closedAt, w.since),
          lt(tickets.closedAt, w.until),
        ),
      )
      .groupBy(sql`1`),
  ]);
  const out = new Map<string, Omit<TicketDay, "key">>();
  const at = (key: string) => {
    let d = out.get(key);
    if (!d) {
      d = { opened: 0, closed: 0, stillOpen: 0 };
      out.set(key, d);
    }
    return d;
  };
  for (const r of opened) {
    const d = at(r.key);
    d.opened = int(r.n);
    d.stillOpen = int(r.open);
  }
  for (const r of closed) at(r.key).closed = int(r.n);
  return out;
}

/**
 * When tickets come in: a 7 x 24 grid of tickets opened, Monday first, by hour of the day in
 * the server's time zone (Pro).
 */
export async function ticketHours(
  db: Db,
  guildId: string,
  w: TicketWindow,
  tz: string,
): Promise<number[][]> {
  const local = sql`${tickets.openedAt} AT TIME ZONE ${tz}`;
  const rows = await db
    .select({
      dow: sql<number>`extract(isodow FROM ${local})::int`,
      hour: sql<number>`extract(hour FROM ${local})::int`,
      n: count(),
    })
    .from(tickets)
    .where(
      and(
        ...scope(guildId, w.topicId),
        gte(tickets.openedAt, w.since),
        lt(tickets.openedAt, w.until),
      ),
    )
    .groupBy(sql`1`, sql`2`);
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => 0));
  for (const r of rows) {
    const day = grid[int(r.dow) - 1];
    if (day && int(r.hour) >= 0 && int(r.hour) < 24) day[int(r.hour)] = int(r.n);
  }
  return grid;
}

/** Each staff member's part in the window (Pro): replies, claims, closes, speed, ratings. */
export async function ticketStaff(
  db: Db,
  guildId: string,
  w: TicketWindow,
): Promise<TicketStaffRow[]> {
  const inTopic = w.topicId
    ? sql`AND EXISTS (SELECT 1 FROM ${tickets} WHERE ${tickets.id} = ${ticketMessages.ticketId} AND ${tickets.topicId} = ${w.topicId})`
    : sql``;
  const [replies, claims, closes] = await Promise.all([
    db
      .select({
        id: ticketMessages.authorId,
        name: sql<string>`max(${ticketMessages.authorName})`,
        replies: count(),
        tickets: sql<number>`count(DISTINCT ${ticketMessages.ticketId})::int`,
      })
      .from(ticketMessages)
      .where(
        and(
          eq(ticketMessages.guildId, guildId),
          eq(ticketMessages.kind, "message"),
          eq(ticketMessages.staff, true),
          isNotNull(ticketMessages.authorId),
          gte(ticketMessages.createdAt, w.since),
          lt(ticketMessages.createdAt, w.until),
          sql`true ${inTopic}`,
        ),
      )
      .groupBy(ticketMessages.authorId),
    db
      .select({
        id: tickets.claimedBy,
        name: sql<string>`max(${tickets.claimedName})`,
        claimed: count(),
        firstResponse: sql<
          number | null
        >`percentile_cont(0.5) WITHIN GROUP (ORDER BY ${minutesBetween(sql`${tickets.firstResponseAt}`, sql`${tickets.openedAt}`)}) FILTER (WHERE ${tickets.firstResponseAt} IS NOT NULL)`,
        rating: sql<number | null>`avg(${tickets.rating})`,
        rated: sql<number>`count(${tickets.rating})::int`,
      })
      .from(tickets)
      .where(
        and(
          ...scope(guildId, w.topicId),
          isNotNull(tickets.claimedBy),
          gte(tickets.openedAt, w.since),
          lt(tickets.openedAt, w.until),
        ),
      )
      .groupBy(tickets.claimedBy),
    db
      .select({ id: tickets.closedBy, name: sql<string>`max(${tickets.closedByName})`, n: count() })
      .from(tickets)
      .where(
        and(
          ...scope(guildId, w.topicId),
          eq(tickets.status, "closed"),
          isNotNull(tickets.closedBy),
          gte(tickets.closedAt, w.since),
          lt(tickets.closedAt, w.until),
        ),
      )
      .groupBy(tickets.closedBy),
  ]);
  const rows = new Map<string, TicketStaffRow>();
  const at = (id: string, name: string) => {
    let r = rows.get(id);
    if (!r) {
      r = {
        id,
        name,
        replies: 0,
        tickets: 0,
        claimed: 0,
        closed: 0,
        firstResponse: null,
        rating: null,
        rated: 0,
      };
      rows.set(id, r);
    }
    return r;
  };
  for (const r of replies) {
    if (!r.id) continue;
    const row = at(r.id, r.name);
    row.replies = int(r.replies);
    row.tickets = int(r.tickets);
  }
  for (const r of claims) {
    if (!r.id) continue;
    const row = at(r.id, r.name);
    row.claimed = int(r.claimed);
    row.firstResponse = num(r.firstResponse);
    row.rating = num(r.rating);
    row.rated = int(r.rated);
  }
  // Closing alone doesn't make someone staff: the opener can close their own ticket.
  for (const r of closes) {
    if (!r.id) continue;
    const row = rows.get(r.id);
    if (row) row.closed = int(r.n);
  }
  return [...rows.values()].sort((x, y) => y.replies - x.replies || y.claimed - x.claimed);
}
