import {
  WORKFLOW_ACCOUNTS,
  WORKFLOW_CONDITIONS,
  WORKFLOW_EVENTS,
  WORKFLOW_LIMITS,
  WORKFLOW_STEPS,
  type Workflow,
  type WorkflowConditionKind,
  type WorkflowEvent,
} from "@garrison/db/cards";

/** A workflow as the canvas holds it: every choice may still be empty, and each card has a key. */
export interface DraftCondition {
  key: number;
  kind: WorkflowConditionKind;
  value: string;
}
export type StepKind = keyof typeof WORKFLOW_STEPS;
export interface DraftStep {
  key: number;
  kind: StepKind;
  roleId?: string;
  hours?: number | null;
  channelId?: string;
  text?: string;
  pingRoleId?: string | null;
  minutes?: number;
}
export interface Draft {
  id: string;
  name: string;
  enabled: boolean;
  event: WorkflowEvent;
  arg: string;
  conditions: DraftCondition[];
  steps: DraftStep[];
}
export interface Places {
  channels: { id: string; name: string }[];
  /** `safe`: a workflow may give or take it. */
  roles: { id: string; name: string; safe: boolean }[];
}
export type Needs = Partial<Record<WorkflowEvent, string>>;

type Bare<T> = Omit<T, "key">;
export type Start = Omit<Draft, "conditions" | "steps"> & {
  conditions: Bare<DraftCondition>[];
  steps: Bare<DraftStep>[];
};

let count = 0;
export const newKey = () => ++count;
export const load = (d: Start): Draft => ({
  ...d,
  conditions: d.conditions.map((c) => ({ ...c, key: newKey() })),
  steps: d.steps.map((s) => ({ ...s, key: newKey() })),
});
export const startOf = (w: Workflow): Start => ({ ...w, arg: w.arg ?? "" });

export const BLANK: Start = {
  id: "",
  name: "",
  enabled: true,
  event: "member_joins",
  arg: "",
  conditions: [],
  steps: [],
};

/** What the save action gets, and what "has anything changed" compares. */
export const bodyOf = (d: Draft) =>
  JSON.stringify({
    name: d.name.trim() || autoName(d),
    enabled: d.enabled,
    event: d.event,
    arg: d.arg || null,
    conditions: d.conditions.map(({ kind, value }) => ({ kind, value })),
    steps: d.steps.map((s) => {
      if (s.kind === "give_role")
        return { kind: s.kind, roleId: s.roleId ?? "", hours: s.hours ?? null };
      if (s.kind === "take_role") return { kind: s.kind, roleId: s.roleId ?? "" };
      if (s.kind === "dm") return { kind: s.kind, text: s.text ?? "" };
      if (s.kind === "wait") return { kind: s.kind, minutes: s.minutes ?? 0 };
      return {
        kind: s.kind,
        channelId: s.channelId ?? "",
        text: s.text ?? "",
        pingRoleId: s.pingRoleId ?? null,
      };
    }),
  });

/** A name for one nobody named: "Boosts the server: post in a channel". */
export function autoName(d: Pick<Draft, "event" | "steps">) {
  const first = d.steps[0];
  const does = first ? `: ${WORKFLOW_STEPS[first.kind].toLowerCase().replace(/^dm/, "DM")}` : "";
  return `${WORKFLOW_EVENTS[d.event].label}${does}`.slice(0, WORKFLOW_LIMITS.name);
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const roleOf = (p: Places, id: string | null | undefined) => p.roles.find((r) => r.id === id);
const days = (v: string) => `${v} day${v === "1" ? "" : "s"}`;

export const HOURS: [number | null, string][] = [
  [null, "For good"],
  [1, "1 hour"],
  [24, "A day"],
  [168, "A week"],
  [720, "30 days"],
];
const CASES: Record<string, string> = {
  warn: "Warning",
  timeout: "Timeout",
  kick: "Kick",
  ban: "Ban",
};

/** What a card says: its title, a chip, a line under it, and what it still needs. */
export interface CardWords {
  title: string;
  chip?: string;
  line: string;
  /** Not filled in, or it points at something deleted. */
  missing?: string;
}

function roleChip(p: Places, id: string | null | undefined): Pick<CardWords, "chip" | "missing"> {
  if (!id) return { missing: "Pick a role" };
  const role = roleOf(p, id);
  if (role) return { chip: `@${role.name}` };
  // No roles at all: Discord didn't answer, so nothing is known to be deleted.
  return p.roles.length ? { missing: "That role was deleted. Pick another" } : {};
}

export function startWords(d: Pick<Draft, "event" | "arg">, p: Places): CardWords {
  const e = WORKFLOW_EVENTS[d.event];
  const words: CardWords = { title: e.label, line: "This starts it" };
  if (e.arg === "role") return { ...words, ...roleChip(p, d.arg) };
  if (e.arg === "level") return { ...words, chip: d.arg ? `Level ${d.arg}` : "Every level" };
  if (e.arg === "case") return { ...words, chip: d.arg ? CASES[d.arg] : "Any kind" };
  if (e.arg === "account")
    return {
      ...words,
      chip: d.arg ? WORKFLOW_ACCOUNTS[d.arg as keyof typeof WORKFLOW_ACCOUNTS] : "Any game",
    };
  return words;
}

export function conditionWords(c: Bare<DraftCondition>, p: Places): CardWords {
  if (WORKFLOW_CONDITIONS[c.kind].value === "role") {
    const title = c.kind === "has_role" ? "Has the role" : "Doesn't have the role";
    return { title, line: "Only then does it go on", ...roleChip(p, c.value) };
  }
  const missing = c.value ? {} : { missing: "Type a number" };
  const v = c.value || "?";
  const by = {
    account_younger: { title: "New account", line: `Made less than ${days(v)} ago` },
    account_older: { title: "Older account", line: `Made at least ${days(v)} ago` },
    level_at_least: { title: "Level", line: `Is level ${v} or higher` },
    raids_missed: { title: "Missed raids", line: `Missed ${v} or more in 30 days` },
  };
  return { ...by[c.kind as keyof typeof by], ...missing };
}

export function stepWords(s: Bare<DraftStep>, p: Places): CardWords {
  if (s.kind === "give_role") {
    const known = HOURS.find(([h]) => h === (s.hours ?? null))?.[1];
    const line = s.hours ? `For ${(known ?? `${s.hours} hours`).toLowerCase()}` : "For good";
    return { title: "Give a role", line, ...roleChip(p, s.roleId) };
  }
  if (s.kind === "take_role")
    return { title: "Take a role", line: "If they have it", ...roleChip(p, s.roleId) };
  if (s.kind === "wait") {
    const n = s.minutes ?? 0;
    return {
      title: "Wait",
      line: n ? `${n} minute${n === 1 ? "" : "s"}, then the next step` : "Pick how long",
      missing: n >= 1 ? undefined : "Pick how long to wait",
    };
  }
  const text = s.text?.trim();
  const line = text ? text.replace(/\s+/g, " ") : "Nothing written yet";
  const unwritten = text ? {} : { missing: "Write the message" };
  if (s.kind === "dm") return { title: "DM the member", chip: "DMs", line, ...unwritten };
  const words = { title: "Post", line };
  if (!s.channelId) return { ...words, missing: "Pick a channel" };
  const channel = p.channels.find((c) => c.id === s.channelId);
  if (!channel && p.channels.length)
    return { ...words, missing: "That channel was deleted. Pick another" };
  if (s.pingRoleId && p.roles.length && !roleOf(p, s.pingRoleId))
    return { ...words, missing: "The role it pings was deleted. Pick another" };
  return { ...words, chip: channel ? `#${channel.name}` : undefined, ...unwritten };
}

/** The first thing that stops it from working, or null. */
export function problemOf(d: Start | Draft, p: Places, needs: Needs): string | null {
  const said = [
    startWords(d, p),
    ...d.conditions.map((c) => conditionWords(c, p)),
    ...d.steps.map((s) => stepWords(s, p)),
  ].find((w) => w.missing)?.missing;
  return said ? `${cap(said)}.` : (needs[d.event] ?? null);
}

export interface Preset {
  key: string;
  group: string;
  about: string;
  start: Start;
}
const preset = (
  key: string,
  group: string,
  about: string,
  start: Partial<Start> & { name: string },
): Preset => ({ key, group, about, start: { ...BLANK, ...start } });

/** Everything but this server's own channels and roles, which the canvas then asks for. */
export const PRESETS: Preset[] = [
  preset("missed-raid", "Raids", "Officers hear who missed which raid.", {
    name: "Tell officers about a missed raid",
    event: "raid_missed",
    steps: [{ kind: "post", text: "{user} missed {what}." }],
  }),
  preset(
    "often-missed",
    "Raids",
    "After three missed raids in 30 days: a friendly DM, and staff.",
    {
      name: "Check in after three missed raids",
      event: "raid_missed",
      conditions: [{ kind: "raids_missed", value: "3" }],
      steps: [
        { kind: "dm", text: "Hey {name}, we missed you at {what}. Everything alright?" },
        { kind: "post", text: "{user} has missed three raids this month." },
      ],
    },
  ),
  preset(
    "proven-character",
    "Members",
    "Proving a WoW character through Battle.net gives a role.",
    {
      name: "Role for a proven character",
      event: "account_linked",
      arg: "wow",
      steps: [{ kind: "give_role" }],
    },
  ),
  preset("trial", "Members", "An accepted application gives a trial role for 30 days.", {
    name: "Start the trial",
    event: "application_accepted",
    steps: [
      { kind: "give_role", hours: 720 },
      { kind: "dm", text: "Welcome to {server}, {name}! Your trial runs for 30 days." },
    ],
  }),
  preset("booster", "Members", "A public thank-you, and a DM.", {
    name: "Thank boosters",
    event: "boosts",
    steps: [
      { kind: "post", text: "{user} just boosted {server}. Thank you!" },
      { kind: "dm", text: "Thanks for boosting {server}, {name}." },
    ],
  }),
  preset("new-account", "Staff", "Staff hear about a join from an account under a week old.", {
    name: "Flag brand-new accounts",
    conditions: [{ kind: "account_younger", value: "7" }],
    steps: [{ kind: "post", text: "{user} joined with an account under a week old." }],
  }),
  preset("banned", "Staff", "Officers see every ban and its reason.", {
    name: "Announce bans to staff",
    event: "case_made",
    arg: "ban",
    steps: [{ kind: "post", text: "{name} was banned: {what}" }],
  }),
];
