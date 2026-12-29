import { and, count, eq, gte, isNull, lt } from "drizzle-orm";
import type { Db } from "../client";
import { guilds, opsEvents, weeklySummarySettings } from "../schema";
import { suppliesUsed } from "./ai-usage";
import { getInsights } from "./insights";
import { getGuildPlan } from "./rally";

const WEEK_MS = 7 * 86_400_000;

export interface WeeklySummarySettingsRow {
  enabled: boolean;
  lastSentAt: Date | null;
}

/** Missing row means on, never sent. */
export async function getWeeklySummarySettings(
  db: Db,
  guildId: string,
): Promise<WeeklySummarySettingsRow> {
  const [row] = await db
    .select({
      enabled: weeklySummarySettings.enabled,
      lastSentAt: weeklySummarySettings.lastSentAt,
    })
    .from(weeklySummarySettings)
    .where(eq(weeklySummarySettings.guildId, guildId));
  return row ?? { enabled: true, lastSentAt: null };
}

/** Dashboard toggle. Creates the row on first change. */
export async function setWeeklySummaryEnabled(db: Db, guildId: string, enabled: boolean) {
  await db
    .insert(weeklySummarySettings)
    .values({ guildId, enabled, updatedAt: new Date() })
    .onConflictDoUpdate({
      target: weeklySummarySettings.guildId,
      set: { enabled, updatedAt: new Date() },
    });
}

/** Servers still in Garrison whose summary is on and due (never sent, or last sent 7 days ago). */
export async function listWeeklySummariesDue(db: Db, now = new Date()) {
  const cutoff = new Date(now.getTime() - WEEK_MS);
  const rows = await db
    .select({
      guildId: guilds.id,
      name: guilds.name,
      lastSentAt: weeklySummarySettings.lastSentAt,
      enabled: weeklySummarySettings.enabled,
    })
    .from(guilds)
    .leftJoin(weeklySummarySettings, eq(weeklySummarySettings.guildId, guilds.id))
    .where(isNull(guilds.leftAt));
  return rows.filter((r) => {
    if (r.enabled === false) return false;
    if (!r.lastSentAt) return true;
    return r.lastSentAt.getTime() <= cutoff.getTime();
  });
}

export async function markWeeklySummarySent(db: Db, guildId: string, at = new Date()) {
  await db
    .insert(weeklySummarySettings)
    .values({ guildId, enabled: true, lastSentAt: at, updatedAt: at })
    .onConflictDoUpdate({
      target: weeklySummarySettings.guildId,
      set: { lastSentAt: at, updatedAt: at },
    });
}

export interface WeeklySummaryData {
  guildId: string;
  guildName: string;
  joins: number;
  messages: number;
  raids: number;
  supplies: number;
  plan: "free" | "pro";
}

/** Last seven days of joins, messages, raids that ran, and supplies used. */
export async function weeklySummaryData(
  db: Db,
  guildId: string,
  guildName: string,
  now = new Date(),
): Promise<WeeklySummaryData> {
  const since = new Date(now.getTime() - WEEK_MS);
  const [insights, raids, supplies, plan] = await Promise.all([
    getInsights(db, guildId, 7, now),
    db
      .select({ n: count() })
      .from(opsEvents)
      .where(
        and(
          eq(opsEvents.guildId, guildId),
          eq(opsEvents.status, "done"),
          gte(opsEvents.startsAt, since),
          lt(opsEvents.startsAt, now),
        ),
      ),
    suppliesUsed(db, { guildId }, { since, now, settled: true }),
    getGuildPlan(db, guildId),
  ]);
  return {
    guildId,
    guildName,
    joins: insights.totals.joins,
    messages: insights.totals.messages,
    raids: Number(raids[0]?.n ?? 0),
    supplies,
    plan,
  };
}

/** Guilds with summaries turned off, for tests. */
export async function weeklySummaryEnabled(db: Db, guildId: string) {
  return (await getWeeklySummarySettings(db, guildId)).enabled;
}
