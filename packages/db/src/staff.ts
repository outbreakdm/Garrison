/**
 * Staff support tools: shared rules for the error log's reference codes and fingerprints.
 * Browser- and Worker-safe (no Node imports): the bot and the dashboard both use these.
 */

/** No 0/O, 1/I/L: a code read aloud or retyped from a screenshot still matches. */
const REF_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const REF_LENGTH = 6;

/** A fresh reference code for one error, e.g. "K7QX2M". */
export function newRefCode(): string {
  const bytes = new Uint8Array(REF_LENGTH);
  globalThis.crypto.getRandomValues(bytes);
  let code = "";
  for (const b of bytes) code += REF_ALPHABET[b % REF_ALPHABET.length];
  return code;
}

/** A bot reference code as typed by someone: trimmed, upper-cased, "Ref" and dashes dropped. */
export function readRefCode(raw: string): string | null {
  const code = raw
    .trim()
    .toUpperCase()
    .replace(/^REF(ERENCE)?[\s:#-]*/, "")
    .replace(/[\s`-]/g, "");
  return new RegExp(`^[${REF_ALPHABET}]{${REF_LENGTH}}$`).test(code) ? code : null;
}

/** A dashboard reference: Next's digest, which is digits (sometimes with an "@E" suffix). */
export function readWebRef(raw: string): string | null {
  const code = raw
    .trim()
    .replace(/^ref(erence)?[\s:#-]*/i, "")
    .trim();
  return /^[0-9]{4,20}(@E[0-9]{1,5})?$/.test(code) ? code : null;
}

/** An ISO time ("2026-12-04T00:46:57.420Z"), which `\b\d+\b` alone can't take apart. */
const TIMESTAMP = /\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}(:?\d{2})?)?/g;

/** postgres-js's own error codes, said plainly. */
const CONNECTION_CODES: Record<string, string> = {
  CONNECTION_DESTROYED: "the connection was closed while it waited",
  CONNECTION_CLOSED: "the connection closed",
  CONNECTION_ENDED: "the connection had already ended",
  CONNECT_TIMEOUT: "couldn't connect in time",
};

function messageOf(error: unknown): string | null {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error)
    return String((error as { message: unknown }).message);
  return null;
}

/** Why a database error happened: a connection problem by name, or Postgres's own message. */
function causeText(cause: unknown): string | null {
  const code =
    cause && typeof cause === "object" && "code" in cause
      ? String((cause as { code: unknown }).code)
      : null;
  if (code && CONNECTION_CODES[code]) return CONNECTION_CODES[code];
  const text = messageOf(cause)?.trim();
  if (!text) return code;
  return code && !text.includes(code) ? `${text} (${code})` : text;
}

/** Drizzle's "Failed query: <sql>\nparams: …", up to the table it was about. */
const FAILED_QUERY =
  /^Failed query: (?:select\b[\s\S]*?\sfrom|update|insert into|delete from)\s+"?(\w+)"?/i;

/**
 * An error as one readable line for the staff error log. Drizzle wraps every database error as
 * "Failed query: <the whole SQL>\nparams: <values>" and keeps the real reason in `cause`; that
 * read as dozens of different problems, one per timestamp in the params, none saying why. This
 * gives "Database query on <table> failed: <why>" instead. Other errors keep their message.
 */
export function describeError(error: unknown): string | null {
  const text = messageOf(error);
  if (text === null) return null;
  const cause =
    error && typeof error === "object" && "cause" in error
      ? causeText((error as { cause: unknown }).cause)
      : null;
  if (text.startsWith("Failed query:")) {
    const table = FAILED_QUERY.exec(text)?.[1];
    const what = table ? `Database query on ${table} failed` : "Database query failed";
    return cause ? `${what}: ${cause}` : what;
  }
  return cause && !text.includes(cause) ? `${text} (${cause})` : text;
}

/**
 * The same problem with different ids, counts, times or durations reads the same: Discord ids,
 * times, other numbers, quoted values and hex ids become placeholders.
 */
export function normalizeErrorMessage(message: string): string {
  return message
    .replace(TIMESTAMP, "<time>")
    .replace(/\b\d{15,21}\b/g, "<id>")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/"[^"]{0,200}"|'[^']{0,200}'/g, '"…"')
    .replace(/\b\d+(\.\d+)?\b/g, "#")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 300);
}

/** FNV-1a, 32 bits, as 8 hex digits. Not for security: only to group the same message. */
function fnv1a(text: string, seed = 0x811c9dc5): string {
  let h = seed >>> 0;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(16).padStart(8, "0");
}

/** One problem's group key: where it happened (bot or web), the context and the message. */
export function errorFingerprint(source: string, context: string | null, message: string) {
  const key = `${source}|${context ?? ""}|${normalizeErrorMessage(message)}`;
  return `${fnv1a(key)}${fnv1a(key, 0x01000193)}`;
}

/** Cut a string to `max` characters, marking the cut. */
export const clipText = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

// --- S5: kill switches ----------------------------------------------------------------------

export interface SwitchArea {
  label: string;
  /** Slash commands, by name. */
  commands: readonly string[];
  /** Buttons, menus and forms, by custom ID prefix (matched as `prefix` or `prefix:…`). */
  prefixes: readonly string[];
  /** Dashboard requests, by kind. */
  actions: readonly string[];
  /** The bot's background sweep steps, by name (paused only when paused for every server). */
  steps: readonly string[];
}

/**
 * What staff can pause from /staff/controls (docs/ROADMAP.md S5), for every server or one.
 * Moderation and the server's own safety tools are never pausable: a paused anti-raid or ban
 * would hurt the people it protects.
 */
export const SWITCH_AREAS = {
  everything: {
    label: "Everything (every command, button and dashboard request)",
    commands: [],
    prefixes: [],
    actions: [],
    steps: [],
  },
  ai: {
    label: "AI assistant",
    commands: ["qm"],
    prefixes: ["qm"],
    actions: ["qm_plan", "qm_chat", "qm_apply", "qm_cancel", "qm_remove", "qm_edit", "undo_build"],
    steps: [],
  },
  economy: {
    label: "Economy",
    commands: ["balance", "daily", "pay", "shop", "buy", "money"],
    prefixes: ["eco", "shopbuy", "shopform", "shoppick"],
    actions: ["economy_adjust", "economy_buy", "economy_purchase", "post_shop_panel"],
    steps: [],
  },
  tickets: {
    label: "Tickets",
    commands: ["ticket"],
    prefixes: ["tk"],
    actions: ["ticket_action", "ticket_reply", "ticket_bulk", "post_ticket_panel"],
    steps: ["Ticket sweep"],
  },
  giveaways: {
    label: "Giveaways",
    commands: ["giveaway"],
    prefixes: ["gw", "gwform"],
    actions: ["start_giveaway", "giveaway_action"],
    steps: ["Giveaway sweep"],
  },
  alerts: {
    label: "Stream alerts and requests",
    commands: [],
    prefixes: ["streampanel", "streamform", "streamreq"],
    actions: ["test_alert", "post_stream_panel", "stream_request_decide"],
    steps: ["Alert sweep", "Subscriber roles"],
  },
  voice: {
    label: "Voice rooms",
    commands: [],
    prefixes: ["vroom", "vroomform", "vroompick"],
    actions: [],
    steps: ["Voice rooms sweep"],
  },
  rally: {
    label: "LFG and raids",
    commands: ["lfg", "raid"],
    prefixes: ["rally", "ops", "lfgpanel", "lfgform"],
    actions: [
      "create_raid",
      "move_signup",
      "call_signups",
      "cancel_raid",
      "close_lfg",
      "create_lfg",
      "lfg_join",
      "lfg_leave",
      "raid_signup",
      "raid_withdraw",
      "raid_answer",
      "post_lineup",
      "post_lfg_panel",
    ],
    steps: ["Rally sweep", "Ops sweep"],
  },
  ranks: {
    label: "Leveling",
    commands: ["rank", "leaderboard", "ranks", "rankcard"],
    prefixes: ["rankcard"],
    actions: ["season_start"],
    steps: ["Voice XP"],
  },
  verification: {
    label: "Verification",
    commands: ["verify"],
    prefixes: ["gate:verify", "verifyq", "verifyq-decide"],
    actions: ["verify_decide", "post_verify_panel", "web_verify"],
    steps: [],
  },
  workflows: {
    label: "Workflows",
    commands: [],
    prefixes: ["workflow"],
    actions: [],
    steps: ["Workflow sweep"],
  },
  messages: {
    label: "Scheduled messages",
    commands: [],
    prefixes: [],
    actions: ["post_message"],
    steps: ["Scheduled messages"],
  },
} as const satisfies Record<string, SwitchArea>;

export type SwitchAreaKey = keyof typeof SWITCH_AREAS;
export const SWITCH_AREA_KEYS = Object.keys(SWITCH_AREAS) as SwitchAreaKey[];

/** One active switch: an area paused for every server (guildId "") or one. */
export interface ActiveSwitch {
  area: string;
  guildId: string;
  reason: string;
}

export type SwitchTarget =
  | { command: string }
  | { customId: string }
  | { action: string }
  | { step: string };

function areaCovers(key: SwitchAreaKey, target: SwitchTarget): boolean {
  const a: SwitchArea = SWITCH_AREAS[key];
  if ("command" in target) return a.commands.includes(target.command);
  if ("customId" in target)
    return a.prefixes.some((p) => target.customId === p || target.customId.startsWith(`${p}:`));
  if ("action" in target) return a.actions.includes(target.action);
  return a.steps.includes(target.step);
}

/**
 * The switch that pauses this command, component, request or sweep step in this server, if
 * any. Staff requests (`staff_…`) are never paused; sweep steps only by a switch for every
 * server (a sweep covers every server at once). "Everything" pauses all but sweeps.
 */
export function pausedBy(
  switches: readonly ActiveSwitch[],
  guildId: string | null,
  target: SwitchTarget,
): ActiveSwitch | null {
  if ("action" in target && target.action.startsWith("staff_")) return null;
  for (const s of switches) {
    if (s.guildId && s.guildId !== guildId) continue;
    if ("step" in target && s.guildId) continue;
    if (!(s.area in SWITCH_AREAS)) continue;
    const key = s.area as SwitchAreaKey;
    if (key === "everything" ? !("step" in target) : areaCovers(key, target)) return s;
  }
  return null;
}

/** What a member sees when they use something paused. */
export function pausedText(s: ActiveSwitch): string {
  const label =
    s.area === "everything"
      ? "Garrison"
      : (SWITCH_AREAS[s.area as SwitchAreaKey]?.label ?? "This feature");
  return `${label} is paused for a moment while the Garrison team fixes something. Try again later.`;
}
