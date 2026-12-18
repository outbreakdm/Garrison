import { count, gte, sql } from "drizzle-orm";
import type { Db } from "../client";
import { referralEvents } from "../schema";

/**
 * Marketing links (docs/marketing plan): garrisonbot.com/?ref=tiktok counts a visit, and the
 * page's Add to Discord buttons go through /add?ref=tiktok, which counts a click and forwards
 * to Discord's invite. A new server is credited to the add click just before it joined.
 */

const REF = /^[a-z0-9][a-z0-9-]{0,39}$/;

/** A ref as stored: lower case letters, digits and dashes, at most 40. Null when it isn't one. */
export function cleanRef(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const ref = raw.trim().toLowerCase();
  return REF.test(ref) ? ref : null;
}

/** Records one visit or add click. Returns the error instead of throwing: never block a page. */
export async function recordReferral(db: Db, ref: string, kind: "visit" | "add"): Promise<unknown> {
  const clean = cleanRef(ref);
  if (!clean) return null;
  return db
    .insert(referralEvents)
    .values({ ref: clean, kind })
    .then(
      () => null,
      (error: unknown) => error ?? new Error("Recording the referral failed"),
    );
}

export interface ReferralRow {
  ref: string;
  visits: number;
  adds: number;
  /** Servers that joined within the match window after an add click from this ref. */
  servers: number;
}

/** A server joining this long after an add click is credited to it. */
export const REFERRAL_MATCH_MINUTES = 30;

/** Visits, add clicks and servers per ref since `since`, most servers first. */
export async function referralSummary(db: Db, since: Date): Promise<ReferralRow[]> {
  const [events, joins] = await Promise.all([
    db
      .select({ ref: referralEvents.ref, kind: referralEvents.kind, n: count() })
      .from(referralEvents)
      .where(gte(referralEvents.at, since))
      .groupBy(referralEvents.ref, referralEvents.kind),
    db.execute<{ ref: string; n: number | string }>(sql`
      SELECT r.ref, count(*) AS n
      FROM guilds g
      CROSS JOIN LATERAL (
        SELECT e.ref FROM referral_events e
        WHERE e.kind = 'add'
          AND e.at <= g.joined_at
          AND e.at > g.joined_at - make_interval(mins => ${REFERRAL_MATCH_MINUTES})
        ORDER BY e.at DESC
        LIMIT 1
      ) r
      WHERE g.joined_at >= ${since.toISOString()}::timestamptz
      GROUP BY r.ref`),
  ]);
  const rows = new Map<string, ReferralRow>();
  const row = (ref: string) => {
    let r = rows.get(ref);
    if (!r) {
      r = { ref, visits: 0, adds: 0, servers: 0 };
      rows.set(ref, r);
    }
    return r;
  };
  for (const e of events) {
    if (e.kind === "visit") row(e.ref).visits = Number(e.n);
    else if (e.kind === "add") row(e.ref).adds = Number(e.n);
  }
  const joinRows = Array.isArray(joins) ? joins : ((joins as { rows?: unknown[] }).rows ?? []);
  for (const j of joinRows as { ref: string; n: number | string }[])
    row(j.ref).servers = Number(j.n);
  return [...rows.values()].sort(
    (a, b) =>
      b.servers - a.servers || b.adds - a.adds || b.visits - a.visits || a.ref.localeCompare(b.ref),
  );
}
