import { and, count, eq, gte, isNull, sql } from "drizzle-orm";
import type { Db } from "../client";
import { funnelEvents, guilds, opsEvents, rallySettings } from "../schema";
import { SETUP_STEPS, setupProgress } from "../setup";
import { hasAppliedQmBuild } from "./quartermaster";
import { readSettings } from "./settings";

/**
 * Conversion funnel: the first time each server reaches a step. Recording never throws, so a
 * missing table or a permission miss can't break the action that triggered it.
 */

export const FUNNEL_KINDS = [
  "setup_completed",
  "first_ai_build",
  "first_group_or_raid",
  "supply_pack",
  "upgraded",
  "ran_out_of_supplies",
] as const;
export type FunnelKind = (typeof FUNNEL_KINDS)[number];

export const FUNNEL_STEPS: { kind: FunnelKind | "joined"; label: string }[] = [
  { kind: "joined", label: "Servers joined" },
  { kind: "setup_completed", label: "Setup completed" },
  { kind: "first_ai_build", label: "First AI build applied" },
  { kind: "first_group_or_raid", label: "First group or raid" },
  { kind: "supply_pack", label: "Supply Pack bought" },
  { kind: "upgraded", label: "Upgraded to Pro or Agency" },
  { kind: "ran_out_of_supplies", label: "Ran out of supplies" },
];

const KINDS = new Set<string>(FUNNEL_KINDS);

async function one<T>(db: Db, query: ReturnType<typeof sql>): Promise<T | undefined> {
  const result = await db.execute<{ result: T }>(query);
  const rows = (Array.isArray(result) ? result : (result as { rows: { result: T }[] }).rows) as {
    result: T;
  }[];
  return rows[0]?.result;
}

/** Record a first-occurrence event. True when this was the first time. Never throws. */
export async function recordFunnelEvent(
  db: Db,
  guildId: string,
  kind: FunnelKind,
): Promise<boolean> {
  if (!KINDS.has(kind) || !/^[0-9]+$/.test(guildId)) return false;
  try {
    return Boolean(
      await one<boolean>(db, sql`SELECT public.record_funnel_event(${guildId}, ${kind}) AS result`),
    );
  } catch {
    return false;
  }
}

/**
 * Setup is done when every Overview step is actually done: Protect, Welcome, the LFG panel,
 * a scheduled raid, and an applied build. Same settings and activity the Overview reads.
 * Skipped steps live in a dashboard cookie, so they do not count as completed here.
 * Records `setup_completed` once.
 */
export async function maybeRecordSetupCompleted(db: Db, guildId: string): Promise<boolean> {
  try {
    const [automod, gate, welcome, built, panel, raids] = await Promise.all([
      readSettings(db, guildId, "automod"),
      readSettings(db, guildId, "gatehouse"),
      readSettings(db, guildId, "welcome"),
      hasAppliedQmBuild(db, guildId),
      db
        .select({ messageId: rallySettings.lfgPanelMessageId })
        .from(rallySettings)
        .where(eq(rallySettings.guildId, guildId)),
      db.select({ n: count() }).from(opsEvents).where(eq(opsEvents.guildId, guildId)),
    ]);
    const progress = setupProgress({
      automodOn: automod?.enabled === true,
      antiRaidOn: gate?.antiRaidEnabled !== false,
      welcomeOn: welcome?.joinEnabled === true,
      lfgPosted: Boolean(panel[0]?.messageId),
      raidScheduled: Number(raids[0]?.n ?? 0) > 0,
      built,
    });
    if (!SETUP_STEPS.every((step) => progress[step] === "done")) return false;
    return recordFunnelEvent(db, guildId, "setup_completed");
  } catch {
    return false;
  }
}

export interface FunnelStepCount {
  kind: FunnelKind | "joined";
  label: string;
  count: number;
  /** Share of the previous step, 0–1. Null for the first step or when the previous count is 0. */
  conversion: number | null;
}

export interface FunnelSummary {
  since: Date;
  steps: FunnelStepCount[];
}

/** Counts and step conversion for events (and joins) since `since`. */
export async function funnelSummary(db: Db, since: Date): Promise<FunnelSummary> {
  const [joined, events] = await Promise.all([
    db
      .select({ n: count() })
      .from(guilds)
      .where(and(gte(guilds.joinedAt, since), isNull(guilds.leftAt))),
    db
      .select({ kind: funnelEvents.kind, n: count() })
      .from(funnelEvents)
      .where(gte(funnelEvents.at, since))
      .groupBy(funnelEvents.kind),
  ]);
  const byKind = new Map(events.map((e) => [e.kind, Number(e.n)]));
  const counts: Record<string, number> = { joined: Number(joined[0]?.n ?? 0) };
  for (const kind of FUNNEL_KINDS) counts[kind] = byKind.get(kind) ?? 0;

  const steps: FunnelStepCount[] = FUNNEL_STEPS.map((step, i) => {
    const n = counts[step.kind] ?? 0;
    // Ran out of supplies is a signal, not the next conversion step after an upgrade.
    const sequential = step.kind !== "ran_out_of_supplies";
    const prev = i === 0 || !sequential ? null : (counts[FUNNEL_STEPS[i - 1]?.kind ?? ""] ?? 0);
    return {
      kind: step.kind,
      label: step.label,
      count: n,
      conversion: prev === null || prev === 0 ? null : n / prev,
    };
  });
  return { since, steps };
}

/** Guilds that already have this event, for tests. */
export async function hasFunnelEvent(db: Db, guildId: string, kind: FunnelKind) {
  const [row] = await db
    .select({ n: count() })
    .from(funnelEvents)
    .where(and(eq(funnelEvents.guildId, guildId), eq(funnelEvents.kind, kind)));
  return (row?.n ?? 0) > 0;
}
