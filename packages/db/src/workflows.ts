/**
 * Workflows (docs/WORKFLOWS.md): when something happens to a member, if these hold, do these.
 * Pure and shared: the dashboard checks a list before saving, the AI assistant's drafts go
 * through the same check, and the bot runs what readWorkflows gives it.
 */

import type { Entitlements } from "./plans";
import type { Parsed } from "./rally";

export type WorkflowArgKind = "role" | "level" | "case" | "account";

/** What can start one. `arg` narrows it: which role, which level, which kind of case. */
export const WORKFLOW_EVENTS = {
  member_joins: { label: "Joins the server", says: "Someone joins", arg: null, needsArg: false },
  member_verified: {
    label: "Passes verification",
    says: "Someone passes verification",
    arg: null,
    needsArg: false,
  },
  role_given: { label: "Gets a role", says: "Someone gets", arg: "role", needsArg: true },
  role_taken: { label: "Loses a role", says: "Someone loses", arg: "role", needsArg: true },
  boosts: { label: "Boosts the server", says: "Someone boosts", arg: null, needsArg: false },
  level_reached: {
    label: "Reaches a level",
    says: "Someone reaches",
    arg: "level",
    needsArg: false,
  },
  account_linked: {
    label: "Links a proven game account",
    says: "Someone links a proven",
    arg: "account",
    needsArg: false,
  },
  raid_missed: {
    label: "Misses a raid",
    says: "Someone misses a raid",
    arg: null,
    needsArg: false,
  },
  case_made: {
    label: "Gets a moderation case",
    says: "Someone gets",
    arg: "case",
    needsArg: false,
  },
  ticket_opened: {
    label: "Opens a ticket",
    says: "Someone opens a ticket",
    arg: null,
    needsArg: false,
  },
  application_sent: {
    label: "Sends an application",
    says: "Someone sends an application",
    arg: null,
    needsArg: false,
  },
  application_accepted: {
    label: "Has an application accepted",
    says: "Someone's application is accepted",
    arg: null,
    needsArg: false,
  },
} as const satisfies Record<
  string,
  { label: string; says: string; arg: WorkflowArgKind | null; needsArg: boolean }
>;
export type WorkflowEvent = keyof typeof WORKFLOW_EVENTS;
export const WORKFLOW_EVENT_KEYS = Object.keys(WORKFLOW_EVENTS) as WorkflowEvent[];

export const WORKFLOW_CASES = {
  warn: "a warning",
  timeout: "a timeout",
  kick: "kicked",
  ban: "banned",
} as const;
/** Game accounts whose owner is proven (Discord Connections, Battle.net sign-in). */
export const WORKFLOW_ACCOUNTS = {
  battlenet: "Battle.net account",
  wow: "WoW character",
  steam: "Steam account",
  riotgames: "Riot account",
  xbox: "Xbox account",
  playstation: "PlayStation account",
  epicgames: "Epic Games account",
} as const;

export const WORKFLOW_CONDITIONS = {
  has_role: { label: "Has the role", value: "role" },
  lacks_role: { label: "Doesn't have the role", value: "role" },
  account_younger: { label: "Account is younger than (days)", value: "number" },
  account_older: { label: "Account is at least (days) old", value: "number" },
  level_at_least: { label: "Level is at least", value: "number" },
  raids_missed: { label: "Raids missed in 30 days, at least", value: "number" },
} as const satisfies Record<string, { label: string; value: "role" | "number" }>;
export type WorkflowConditionKind = keyof typeof WORKFLOW_CONDITIONS;
export interface WorkflowCondition {
  kind: WorkflowConditionKind;
  /** A role's id, or a whole number as text. */
  value: string;
}

export const WORKFLOW_STEPS = {
  give_role: "Give a role",
  take_role: "Take a role",
  post: "Post in a channel",
  dm: "DM the member",
  wait: "Wait",
} as const;
export type WorkflowStep =
  | {
      kind: "give_role";
      roleId: string /** Taken off again after this long. Null: kept. */;
      hours: number | null;
    }
  | { kind: "take_role"; roleId: string }
  | {
      kind: "post";
      channelId: string;
      text: string /** The one role it pings. */;
      pingRoleId: string | null;
    }
  | { kind: "dm"; text: string }
  | { kind: "wait"; minutes: number };

export interface Workflow {
  /** Stable across edits. */
  id: string;
  name: string;
  enabled: boolean;
  event: WorkflowEvent;
  /** The role, level, case or account it's about. Null: any. */
  arg: string | null;
  conditions: WorkflowCondition[];
  steps: WorkflowStep[];
}

export const WORKFLOW_LIMITS = {
  /** The most a server can keep, Pro included. */
  max: 25,
  name: 60,
  conditions: 3,
  steps: 5,
  text: 1500,
  level: 500,
  days: 3650,
  raids: 50,
  /** A role given for a while: a year at most. */
  hours: 8760,
  /** A wait between steps: a minute to a week. */
  waitMinutes: 10_080,
} as const;
/** How long a run is kept. */
export const WORKFLOW_RUN_DAYS = 30;

export const WORKFLOW_PLACEHOLDERS = [
  { token: "{user}", about: "mentions them (never pings)" },
  { token: "{name}", about: "their name" },
  { token: "{server}", about: "this server's name" },
  { token: "{count}", about: "how many members there are" },
  { token: "{what}", about: "the level, raid, reason or topic" },
] as const;

const ID = /^[a-z0-9]{6,16}$/;
const SNOWFLAKE = /^\d{17,20}$/;
const own = <T extends object>(o: T, k: unknown): k is keyof T =>
  typeof k === "string" && Object.hasOwn(o, k);
const text = (v: unknown) => (typeof v === "string" ? v.trim().replace(/\r\n/g, "\n") : "");
const whole = (v: unknown, min: number, max: number) => {
  const n =
    typeof v === "number" ? v : typeof v === "string" && /^\d+$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};

export const workflowLimit = (ent: Entitlements) => ent["workflows.count"];

/** One workflow, or why it isn't one. */
export function parseWorkflow(raw: unknown, i = 0): Parsed<Workflow> {
  const fallback = `Workflow ${i + 1}`;
  const fail = (error: string) => ({ ok: false as const, error });
  if (!raw || typeof raw !== "object") return fail(`${fallback} isn't valid.`);
  const r = raw as Record<string, unknown>;
  const name = text(r.name);
  if (typeof r.id !== "string" || !ID.test(r.id))
    return fail(`${name || fallback} has no valid ID. Refresh and try again.`);
  if (!name) return fail("Give the workflow a name.");
  if (name.length > WORKFLOW_LIMITS.name)
    return fail(`Names hold ${WORKFLOW_LIMITS.name} characters.`);
  if (!own(WORKFLOW_EVENTS, r.event)) return fail(`${name}: pick what starts it.`);
  const event = r.event;
  const rule = WORKFLOW_EVENTS[event];
  let arg: string | null = null;
  const given = typeof r.arg === "number" ? String(r.arg) : text(r.arg);
  if (rule.arg && given) {
    if (rule.arg === "role" && !SNOWFLAKE.test(given))
      return fail(`${name}: pick the role from this server's list.`);
    if (rule.arg === "level" && whole(given, 1, WORKFLOW_LIMITS.level) === null)
      return fail(`${name}: the level goes from 1 to ${WORKFLOW_LIMITS.level}.`);
    if (rule.arg === "case" && !own(WORKFLOW_CASES, given))
      return fail(`${name}: pick a warning, a timeout, a kick or a ban.`);
    if (rule.arg === "account" && !own(WORKFLOW_ACCOUNTS, given))
      return fail(`${name}: pick a kind of account from the list.`);
    arg = rule.arg === "level" ? String(Number(given)) : given;
  }
  if (rule.needsArg && !arg) return fail(`${name}: pick the role that starts it.`);

  const rawIf = Array.isArray(r.conditions) ? r.conditions : [];
  if (rawIf.length > WORKFLOW_LIMITS.conditions)
    return fail(`${name}: up to ${WORKFLOW_LIMITS.conditions} conditions.`);
  const conditions: WorkflowCondition[] = [];
  for (const c of rawIf as Record<string, unknown>[]) {
    if (!own(WORKFLOW_CONDITIONS, c?.kind)) return fail(`${name}: one condition isn't valid.`);
    if (WORKFLOW_CONDITIONS[c.kind].value === "role") {
      const id = text(c.value);
      if (!SNOWFLAKE.test(id)) return fail(`${name}: pick a role for each condition.`);
      conditions.push({ kind: c.kind, value: id });
      continue;
    }
    const max =
      c.kind === "level_at_least"
        ? WORKFLOW_LIMITS.level
        : c.kind === "raids_missed"
          ? WORKFLOW_LIMITS.raids
          : WORKFLOW_LIMITS.days;
    const n = whole(c.value, 1, max);
    if (n === null)
      return fail(
        `${name}: "${WORKFLOW_CONDITIONS[c.kind].label}" goes from 1 to ${max.toLocaleString("en-US")}.`,
      );
    conditions.push({ kind: c.kind, value: String(n) });
  }

  const rawSteps = Array.isArray(r.steps) ? r.steps : [];
  if (!rawSteps.length) return fail(`${name}: add at least one thing for Garrison to do.`);
  if (rawSteps.length > WORKFLOW_LIMITS.steps)
    return fail(`${name}: up to ${WORKFLOW_LIMITS.steps} steps.`);
  const steps: WorkflowStep[] = [];
  for (const s of rawSteps as Record<string, unknown>[]) {
    if (!own(WORKFLOW_STEPS, s?.kind)) return fail(`${name}: one step isn't valid.`);
    if (s.kind === "give_role" || s.kind === "take_role") {
      const roleId = text(s.roleId);
      if (!SNOWFLAKE.test(roleId)) return fail(`${name}: pick a role for each role step.`);
      if (s.kind === "take_role") {
        steps.push({ kind: "take_role", roleId });
        continue;
      }
      const forever = s.hours === null || s.hours === undefined || s.hours === "";
      const hours = forever ? null : whole(s.hours, 1, WORKFLOW_LIMITS.hours);
      if (!forever && hours === null)
        return fail(`${name}: a role is given for 1 to 8,760 hours, or for good.`);
      steps.push({ kind: "give_role", roleId, hours });
      continue;
    }
    if (s.kind === "wait") {
      const minutes = whole(s.minutes, 1, WORKFLOW_LIMITS.waitMinutes);
      if (minutes === null)
        return fail(
          `${name}: a wait is 1 to ${WORKFLOW_LIMITS.waitMinutes.toLocaleString("en-US")} minutes.`,
        );
      steps.push({ kind: "wait", minutes });
      continue;
    }
    const words = text(s.text);
    if (!words) return fail(`${name}: write what Garrison says.`);
    if (words.length > WORKFLOW_LIMITS.text)
      return fail(
        `${name}: messages hold ${WORKFLOW_LIMITS.text.toLocaleString("en-US")} characters.`,
      );
    if (/@(everyone|here)\b/.test(words))
      return fail(`${name}: messages can't mention @everyone or @here.`);
    if (s.kind === "dm") {
      steps.push({ kind: "dm", text: words });
      continue;
    }
    const channelId = text(s.channelId);
    if (!SNOWFLAKE.test(channelId)) return fail(`${name}: pick the channel to post in.`);
    const ping = text(s.pingRoleId);
    if (ping && !SNOWFLAKE.test(ping)) return fail(`${name}: pick the role to ping from the list.`);
    steps.push({ kind: "post", channelId, text: words, pingRoleId: ping || null });
  }
  return {
    ok: true,
    value: { id: r.id, name, enabled: r.enabled !== false, event, arg, conditions, steps },
  };
}

/**
 * A server's whole list, as the dashboard saves it. `before` is what's saved: a server back on
 * Free keeps workflows it made on Pro, but adds none past the Free limit.
 */
export function checkWorkflows(
  raw: unknown,
  ent: Entitlements,
  before: Workflow[] = [],
): Parsed<Workflow[]> {
  if (!Array.isArray(raw)) return { ok: false, error: "Workflows must be a list." };
  if (raw.length > WORKFLOW_LIMITS.max)
    return { ok: false, error: `A server can have ${WORKFLOW_LIMITS.max} workflows.` };
  const limit = workflowLimit(ent);
  if (raw.length > limit && raw.length > before.length)
    return {
      ok: false,
      error: `Free servers can have ${limit} workflows. Garrison Pro allows ${WORKFLOW_LIMITS.max}.`,
    };
  const out: Workflow[] = [];
  for (const [i, x] of raw.entries()) {
    const w = parseWorkflow(x, i);
    if (!w.ok) return w;
    if (out.some((o) => o.id === w.value.id))
      return { ok: false, error: "Two workflows share an ID. Refresh and try again." };
    out.push(w.value);
  }
  return { ok: true, value: out };
}

/** A stored list, read leniently: one that doesn't make sense is left out. */
export function readWorkflows(raw: unknown): Workflow[] {
  if (!Array.isArray(raw)) return [];
  return raw.flatMap((x, i) => {
    const w = parseWorkflow(x, i);
    return w.ok ? [w.value] : [];
  });
}

/** The ones working on this plan: within its limit (the first ones in the list), and on. */
export const activeWorkflows = (list: Workflow[], ent: Entitlements) =>
  list.slice(0, workflowLimit(ent)).filter((w) => w.enabled);

/** The channels and roles one uses, to check against the server. `gives`: roles it hands out or takes. */
export function workflowTargets(w: Workflow) {
  const channels: string[] = [];
  const gives: string[] = [];
  const names: string[] = [];
  if (WORKFLOW_EVENTS[w.event].arg === "role" && w.arg) names.push(w.arg);
  for (const c of w.conditions)
    if (WORKFLOW_CONDITIONS[c.kind].value === "role") names.push(c.value);
  for (const s of w.steps) {
    if (s.kind === "give_role" || s.kind === "take_role") gives.push(s.roleId);
    if (s.kind === "post") {
      channels.push(s.channelId);
      if (s.pingRoleId) names.push(s.pingRoleId);
    }
  }
  return { channels, gives, names };
}

/** Whether an event starts it: the same kind, and the role, level, case or account it names. */
export function workflowStarts(w: Workflow, event: WorkflowEvent, arg: string | null) {
  return w.event === event && (w.arg === null || w.arg === arg);
}

export interface WorkflowFacts {
  roleIds: ReadonlySet<string>;
  accountAgeDays: number;
  level: number;
  raidsMissed: number;
}

function conditionHolds(c: WorkflowCondition, f: WorkflowFacts): boolean {
  switch (c.kind) {
    case "has_role":
      return f.roleIds.has(c.value);
    case "lacks_role":
      return !f.roleIds.has(c.value);
    case "account_younger":
      return f.accountAgeDays < Number(c.value);
    case "account_older":
      return f.accountAgeDays >= Number(c.value);
    case "level_at_least":
      return f.level >= Number(c.value);
    case "raids_missed":
      return f.raidsMissed >= Number(c.value);
  }
}

/** Whether every condition holds. */
export const workflowHolds = (w: Workflow, f: WorkflowFacts) =>
  w.conditions.every((c) => conditionHolds(c, f));

export interface WorkflowVars {
  userId: string;
  name: string;
  server: string;
  count: number;
  what: string;
}
/** A text with its placeholders filled, in one pass so a name can't smuggle one in. */
export const fillWorkflowText = (t: string, v: WorkflowVars) =>
  t
    .replace(/\{(user|name|server|count|what)\}/g, (_, k: string) =>
      k === "user"
        ? `<@${v.userId}>`
        : k === "name"
          ? v.name
          : k === "server"
            ? v.server
            : k === "count"
              ? v.count.toLocaleString("en-US")
              : v.what,
    )
    .slice(0, 2000);

const plural = (n: number, word: string) =>
  `${n.toLocaleString("en-US")} ${word}${n === 1 ? "" : "s"}`;
const span = (hours: number) =>
  hours % 24 === 0 ? plural(hours / 24, "day") : plural(hours, "hour");

function conditionWords(c: WorkflowCondition, name: (id: string) => string): string {
  const n = Number(c.value);
  switch (c.kind) {
    case "has_role":
      return `they have ${name(c.value)}`;
    case "lacks_role":
      return `they don't have ${name(c.value)}`;
    case "account_younger":
      return `their account is under ${plural(n, "day")} old`;
    case "account_older":
      return `their account is at least ${plural(n, "day")} old`;
    case "level_at_least":
      return `they're level ${n} or higher`;
    case "raids_missed":
      return `they missed ${plural(n, "raid")} or more in 30 days`;
  }
}

function stepWords(s: WorkflowStep, name: (id: string) => string): string {
  switch (s.kind) {
    case "give_role":
      return `give ${name(s.roleId)}${s.hours ? ` for ${span(s.hours)}` : ""}`;
    case "take_role":
      return `take ${name(s.roleId)}`;
    case "post":
      return `post in ${name(s.channelId)}${s.pingRoleId ? `, pinging ${name(s.pingRoleId)}` : ""}`;
    case "dm":
      return "DM them";
    case "wait":
      return `wait ${plural(s.minutes, "minute")}`;
  }
}

export interface DryRunStep {
  kind: WorkflowStep["kind"];
  says: string;
  detail: string | null;
}

export interface DryRunResult {
  holds: boolean;
  conditions: { says: string; holds: boolean }[];
  steps: DryRunStep[];
}

/**
 * What a workflow would do for a sample member, with no Discord writes. Conditions that
 * don't hold still list the steps, marked as skipped.
 */
export function dryRunWorkflow(
  w: Workflow,
  facts: WorkflowFacts,
  vars: WorkflowVars,
  name: (id: string) => string,
): DryRunResult {
  const conditions = w.conditions.map((c) => ({
    says: conditionWords(c, name),
    holds: conditionHolds(c, facts),
  }));
  const holds = conditions.every((c) => c.holds);
  const steps = w.steps.map((s) => {
    const says = stepWords(s, name);
    if (!holds) return { kind: s.kind, says, detail: "Skipped: a condition doesn't hold." };
    if (s.kind === "post" || s.kind === "dm")
      return { kind: s.kind, says, detail: fillWorkflowText(s.text, vars) };
    if (s.kind === "wait")
      return {
        kind: s.kind,
        says,
        detail: `Garrison waits ${plural(s.minutes, "minute")}, then continues. The wait is kept if the bot restarts.`,
      };
    return { kind: s.kind, says, detail: null };
  });
  return { holds, conditions, steps };
}

/** One in words, for its row and the AI assistant's draft. `name` turns an id into "#x" or "@x". */
export function workflowWords(w: Workflow, name: (id: string) => string) {
  const rule = WORKFLOW_EVENTS[w.event];
  let when: string = rule.says;
  if (rule.arg === "role") when += ` ${name(w.arg ?? "")}`;
  if (rule.arg === "level") when += w.arg ? ` level ${w.arg}` : " a new level";
  if (rule.arg === "account")
    when += ` ${w.arg ? WORKFLOW_ACCOUNTS[w.arg as keyof typeof WORKFLOW_ACCOUNTS] : "game account"}`;
  if (rule.arg === "case")
    when =
      w.arg === "kick" || w.arg === "ban"
        ? `Someone is ${WORKFLOW_CASES[w.arg]}`
        : `Someone gets ${w.arg ? WORKFLOW_CASES[w.arg as "warn" | "timeout"] : "a moderation case"}`;
  const conditions = w.conditions.map((c) => conditionWords(c, name));
  const steps = w.steps.map((s) => stepWords(s, name));
  return { when, conditions, steps };
}
