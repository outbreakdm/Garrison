import {
  type QM_ROLE_PERMISSIONS,
  QM_SETTINGS,
  QM_SETTINGS_MODULES,
  type QmBuild,
  type QmEdit,
  type QmOperation,
  type QmSettingsModule,
} from "@garrison/db";
import type { NavIconName } from "@/components/NavIcon";
import type { ServerLayout } from "./discord";

/**
 * What the AI assistant's page works out before it draws: a reply's text as blocks, a draft as
 * groups for its card, each item's settings for its editor, and what to offer someone who
 * hasn't said anything yet. Pure, so it's unit tested.
 */

/* --- Features ------------------------------------------------------------------------------ */

/** Each feature's page, its icon, its switch if it has one, and else what says it's set up. */
export const FEATURES: Record<
  QmSettingsModule,
  { href: string; icon: NavIconName; on?: string; set?: string }
> = {
  suggestions: { href: "/suggestions", icon: "suggestions", on: "enabled" },
  starboard: { href: "/honors", icon: "starboard", on: "enabled" },
  voice: { href: "/voice", icon: "voice", on: "enabled" },
  automod: { href: "/watch", icon: "moderation", on: "enabled" },
  welcome: { href: "/herald", icon: "welcome", on: "joinEnabled" },
  ranks: { href: "/ranks", icon: "leveling", on: "enabled" },
  ledger: { href: "/ledger", icon: "logs", set: "channelId" },
  watch: { href: "/watch", icon: "moderation", set: "logChannelId" },
  gatehouse: { href: "/gatehouse", icon: "security", on: "antiRaidEnabled" },
  ops: { href: "/rally", icon: "groups", set: "trackAttendance" },
  escalation: { href: "/watch", icon: "moderation", set: "rules" },
  rewards: { href: "/ranks", icon: "leveling", set: "rewards" },
  alerts: { href: "/beacon", icon: "alerts", set: "feeds" },
  economy: { href: "/economy", icon: "economy", on: "enabled" },
  rally: { href: "/rally", icon: "groups", set: "templates" },
  invites: { href: "/invites", icon: "invites", set: "labels" },
  stats: { href: "/stats", icon: "stats", on: "enabled" },
  tickets: { href: "/parley", icon: "tickets", set: "staffRoleIds" },
  utilities: { href: "/utilities", icon: "utilities", on: "restoreRoles" },
  fun: { href: "/fun", icon: "fun", on: "birthdaysEnabled" },
  workflows: { href: "/workflows", icon: "workflows", set: "workflows" },
  members: { href: "/settings", icon: "accounts", on: "publicPage" },
};

export type FeatureValues = Partial<Record<QmSettingsModule, Record<string, unknown> | null>>;

/** Whether a feature is on: its switch, or for a list, something in it. */
export function featureOn(m: QmSettingsModule, values: FeatureValues): boolean {
  const { on, set } = FEATURES[m];
  const v = values[m] ?? {};
  if (on) return v[on] === true;
  const x = set ? v[set] : null;
  return Array.isArray(x) ? x.length > 0 : Boolean(x);
}

/** The features' values as a draft would leave them. */
export function draftValues(values: FeatureValues, settings: QmBuild["settings"]): FeatureValues {
  const out: FeatureValues = { ...values };
  for (const c of settings ?? [])
    out[c.module as QmSettingsModule] = {
      ...(out[c.module as QmSettingsModule] ?? {}),
      [c.field]: c.to,
    };
  return out;
}

/* --- Starters ------------------------------------------------------------------------------ */

export interface Starter {
  icon: NavIconName;
  text: string;
}

/** Things worth asking for, best first, each only while that feature is off. */
const OFFERS: [QmSettingsModule | null, Starter][] = [
  ["automod", { icon: "moderation", text: "Block spam and scam links" }],
  ["welcome", { icon: "welcome", text: "Welcome new members" }],
  ["tickets", { icon: "tickets", text: "Set up support tickets" }],
  ["voice", { icon: "voice", text: "Let members make their own voice rooms" }],
  ["ranks", { icon: "leveling", text: "Reward active members with levels" }],
  ["gatehouse", { icon: "security", text: "Protect the server from raids" }],
  ["suggestions", { icon: "suggestions", text: "Collect ideas members can vote on" }],
  [null, { icon: "groups", text: "Add a section for a game we play" }],
  [null, { icon: "roles", text: "Tidy up our channels and roles" }],
];

/** Four first messages: three this server doesn't have yet, and one that asks what's missing. */
export function starters(values: FeatureValues): Starter[] {
  return [
    ...OFFERS.filter(([m]) => !m || !featureOn(m, values))
      .slice(0, 3)
      .map(([, s]) => s),
    { icon: "insights", text: "What's missing on my server?" },
  ];
}

/* --- A reply's text ------------------------------------------------------------------------ */

export type ItemState = "new" | "changed" | "gone";
export interface NamedItem {
  kind: "channel" | "role";
  name: string;
  state?: ItemState;
}
export type Inline =
  | { t: "text"; text: string }
  | { t: "bold"; text: string }
  | { t: "code"; text: string }
  | { t: "item"; item: NamedItem };
export type Block =
  | { t: "p"; lines: Inline[][] }
  | { t: "list"; ordered: boolean; items: Inline[][] };

const escaped = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** One pattern for the server's own names after # or @, longest first so "@Gold+" beats "@Gold". */
function namePattern(items: NamedItem[]) {
  const of = (kind: NamedItem["kind"]) =>
    items
      .filter((i) => i.kind === kind && i.name)
      .map((i) => i.name)
      .sort((a, b) => b.length - a.length)
      .map(escaped)
      .join("|");
  const parts = [
    of("channel") && `#(?:${of("channel")})(?![\\p{L}\\p{N}_-])`,
    of("role") && `@(?:${of("role")})(?![\\p{L}\\p{N}_])`,
  ].filter(Boolean);
  return ["\\*\\*[^*\\n]+\\*\\*", "`[^`\\n]+`", ...parts].join("|");
}

/**
 * A reply as blocks: paragraphs and lists, with bold, code, and the channels and roles it names
 * that this server or its draft really has. Everything stays text (nothing becomes a link or
 * HTML), so whatever a reply says can't do anything.
 */
export function replyBlocks(text: string, items: NamedItem[]): Block[] {
  const pattern = namePattern(items);
  const inline = (s: string): Inline[] => {
    const out: Inline[] = [];
    let at = 0;
    for (const m of s.matchAll(new RegExp(pattern, "gu"))) {
      if (m.index > at) out.push({ t: "text", text: s.slice(at, m.index) });
      const hit = m[0];
      if (hit.startsWith("**")) out.push({ t: "bold", text: hit.slice(2, -2) });
      else if (hit.startsWith("`")) out.push({ t: "code", text: hit.slice(1, -1) });
      else {
        const kind = hit[0] === "#" ? "channel" : "role";
        const item = items.find((i) => i.kind === kind && i.name === hit.slice(1));
        out.push(item ? { t: "item", item } : { t: "text", text: hit });
      }
      at = m.index + hit.length;
    }
    if (at < s.length) out.push({ t: "text", text: s.slice(at) });
    return out;
  };
  const blocks: Block[] = [];
  let open = false;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (!line) {
      open = false;
      continue;
    }
    const bullet = line.match(/^(?:[-*•]|(\d{1,2})[.)])\s+(.+)$/);
    const last = open ? blocks.at(-1) : undefined;
    if (bullet) {
      const ordered = bullet[1] !== undefined;
      const item = inline(bullet[2] as string);
      if (last?.t === "list" && last.ordered === ordered) last.items.push(item);
      else blocks.push({ t: "list", ordered, items: [item] });
    } else if (last?.t === "p") last.lines.push(inline(line));
    else blocks.push({ t: "p", lines: [inline(line)] });
    open = true;
  }
  return blocks;
}

/** The names a reply can mean: the server's, and what its draft makes, renames or deletes. */
export function namedItems(
  layout: ServerLayout | null,
  build?: Pick<QmBuild, "plan" | "edits">,
): NamedItem[] {
  const out = new Map<string, NamedItem>();
  const add = (kind: NamedItem["kind"], name: string, state?: ItemState) =>
    out.set(`${kind}:${name}`, { kind, name, ...(state ? { state } : {}) });
  for (const c of [
    ...(layout?.loose ?? []),
    ...(layout?.categories ?? []).flatMap((x) => x.channels),
  ])
    add("channel", c.name);
  for (const r of layout?.roles ?? []) add("role", r.name);
  for (const e of build?.edits ?? []) {
    if (e.kind.endsWith("_category")) continue;
    const kind = e.kind.endsWith("_role") ? "role" : "channel";
    add(kind, e.was, e.kind.startsWith("delete_") ? "gone" : "changed");
    if (e.name) add(kind, e.name, "changed");
  }
  for (const o of build?.plan ?? [])
    if (o.kind !== "create_category")
      add(o.kind === "create_role" ? "role" : "channel", o.name, "new");
  return [...out.values()];
}

/* --- The draft's card ---------------------------------------------------------------------- */

export interface PlanGroup {
  /** The panel's tab that shows it. */
  tab: "channels" | "roles" | "modules" | "changes";
  label: string;
  names: string[];
  added: number;
  changed: number;
  deleted: number;
}

/** What a draft does, by where the panel shows it. Groups it doesn't touch are left out. */
export function planGroups(
  build: Pick<QmBuild, "plan" | "edits" | "orders" | "settings" | "posts" | "writes">,
): PlanGroup[] {
  const edits = build.edits ?? [];
  const orders = build.orders ?? [];
  const opName = (o: QmOperation) =>
    o.kind === "create_role"
      ? `@${o.name}`
      : o.kind === "create_text_channel"
        ? `#${o.name}`
        : o.name;
  const editName = (e: QmEdit) => {
    const name = e.name ?? e.was;
    return e.kind.endsWith("_role") ? `@${name}` : e.kind.endsWith("_channel") ? `#${name}` : name;
  };
  const gone = (e: QmEdit) => e.kind.startsWith("delete_");
  const group = (tab: "channels" | "roles", label: string): PlanGroup => {
    const roles = tab === "roles";
    const ops = build.plan.filter((o) => (o.kind === "create_role") === roles);
    const mine = edits.filter((e) => e.kind.endsWith("_role") === roles);
    const sorted = orders.filter((o) => (o.scope === "roles") === roles).length;
    return {
      tab,
      label,
      // Deletions first: they're what to look at before applying.
      names: [
        ...mine.filter(gone).map(editName),
        ...ops.map(opName),
        ...mine.filter((e) => !gone(e)).map(editName),
        ...(sorted ? ["new order"] : []),
      ],
      added: ops.length,
      changed: mine.filter((e) => !gone(e)).length + sorted,
      deleted: mine.filter(gone).length,
    };
  };
  const modules = [...new Set((build.settings ?? []).map((c) => c.module))] as QmSettingsModule[];
  const texts = (build.writes ?? []).length;
  const posts = (build.posts ?? []).length;
  return [
    group("channels", "Channels"),
    group("roles", "Roles"),
    {
      tab: "modules" as const,
      label: "Features",
      names: modules.map((m) => QM_SETTINGS[m]?.label ?? m),
      added: 0,
      changed: (build.settings ?? []).length,
      deleted: 0,
    },
    {
      tab: "changes" as const,
      label: "Messages",
      names: [...(texts ? [`${texts} written`] : []), ...(posts ? [`${posts} posted`] : [])],
      added: texts + posts,
      changed: 0,
      deleted: 0,
    },
  ].filter((g) => g.added + g.changed + g.deleted > 0);
}

/* --- One item's editor --------------------------------------------------------------------- */

export interface ItemValues {
  /** Its id, or the ref of one the draft makes: what a hand change calls it. */
  target: string;
  type: "text" | "voice" | "other" | "category" | "role";
  isNew: boolean;
  /** The draft changes it, so it can go back to how it is. */
  touched: boolean;
  gone: boolean;
  /** Why it can't be changed here. */
  locked?: string;
  name: string;
  parent: string | null;
  topic: string;
  slowmodeSeconds: number;
  userLimit: number;
  nsfw: boolean;
  access: { privateTo: string[]; readOnly: boolean; posters: string[] };
  color: number;
  hoist: boolean;
  mentionable: boolean;
  permissions: string[];
}

const VIEW = 1n << 10n;
const SEND = 1n << 11n;
const SPEAK = 1n << 21n;
/** Where Discord keeps each permission the assistant can give a role. */
const ROLE_BITS: Record<keyof typeof QM_ROLE_PERMISSIONS, bigint> = {
  attach_files: 1n << 15n,
  embed_links: 1n << 14n,
  add_reactions: 1n << 6n,
  external_emoji: 1n << 18n,
  external_stickers: 1n << 37n,
  create_threads: 1n << 35n,
  send_in_threads: 1n << 38n,
  stream: 1n << 9n,
  voice_activity: 1n << 25n,
  change_nickname: 1n << 26n,
};
const bits = (s?: string) => {
  try {
    return BigInt(s ?? "0");
  } catch {
    return 0n;
  }
};

const BLANK: Omit<ItemValues, "target" | "type" | "name"> = {
  isNew: false,
  touched: false,
  gone: false,
  parent: null,
  topic: "",
  slowmodeSeconds: 0,
  userLimit: 0,
  nsfw: false,
  access: { privateTo: [], readOnly: false, posters: [] },
  color: 0,
  hoist: false,
  mentionable: false,
  permissions: [],
};

/** Every item as the draft leaves it, by its row's key in the panel (previewServer's). */
export function itemValues(
  layout: ServerLayout,
  everyoneId: string,
  build: Pick<QmBuild, "plan" | "edits"> | null,
  locked: Record<string, string>,
): Record<string, ItemValues> {
  const out: Record<string, ItemValues> = {};
  const plain = new Set(layout.roles.filter((r) => !r.managed).map((r) => r.id));
  const channel = (c: ServerLayout["loose"][number], parent: string | null) => {
    const everyone = c.overwrites?.find((o) => o.id === everyoneId);
    const talk = c.kind === "voice" ? SPEAK : SEND;
    const allowed = (bit: bigint) =>
      (c.overwrites ?? [])
        .filter((o) => plain.has(o.id) && (bits(o.allow) & bit) !== 0n)
        .map((o) => o.id);
    const hidden = (bits(everyone?.deny) & VIEW) !== 0n;
    const readOnly = (bits(everyone?.deny) & talk) !== 0n;
    out[c.id] = {
      ...BLANK,
      target: c.id,
      type: c.kind,
      name: c.name,
      parent,
      topic: c.topic ?? "",
      slowmodeSeconds: c.slowmode ?? 0,
      userLimit: c.userLimit ?? 0,
      nsfw: c.nsfw ?? false,
      access: {
        privateTo: hidden ? allowed(VIEW) : [],
        readOnly,
        posters: readOnly ? allowed(talk) : [],
      },
    };
  };
  for (const c of layout.loose) channel(c, null);
  for (const cat of layout.categories) {
    out[cat.id] = { ...BLANK, target: cat.id, type: "category", name: cat.name };
    for (const c of cat.channels) channel(c, cat.id);
  }
  for (const r of layout.roles)
    out[r.id] = {
      ...BLANK,
      target: r.id,
      type: "role",
      name: r.name,
      color: r.color,
      hoist: r.hoist ?? false,
      mentionable: r.mentionable ?? false,
      permissions: Object.entries(ROLE_BITS)
        .filter(([, bit]) => (bits(r.permissions) & bit) !== 0n)
        .map(([k]) => k),
      ...(locked[r.id] ? { locked: locked[r.id] } : {}),
    };
  for (const e of build?.edits ?? []) {
    const was = out[e.id];
    if (!was) continue;
    const { kind, id: _id, was: _was, by: _by, syncWithCategory: _sync, ...set } = e;
    out[e.id] = {
      ...was,
      ...(Object.fromEntries(
        Object.entries(set).filter(([, v]) => v !== undefined),
      ) as Partial<ItemValues>),
      touched: true,
      gone: kind.startsWith("delete_"),
    };
  }
  for (const o of build?.plan ?? [])
    out[`new:${o.ref}`] = {
      ...BLANK,
      target: o.ref,
      type:
        o.kind === "create_role"
          ? "role"
          : o.kind === "create_category"
            ? "category"
            : o.kind === "create_voice_channel"
              ? "voice"
              : "text",
      isNew: true,
      name: o.name,
      parent: o.parent ?? null,
      topic: o.topic ?? "",
      slowmodeSeconds: o.slowmodeSeconds ?? 0,
      userLimit: o.userLimit ?? 0,
      access: { privateTo: o.privateTo, readOnly: o.readOnly ?? false, posters: o.posters ?? [] },
      color: o.color ?? 0,
      hoist: o.hoist,
      mentionable: o.mentionable,
      permissions: o.permissions ?? [],
    };
  return out;
}

/** Features in the panel's order: what the draft sets up first, then on, then off. */
export function featureOrder(settings: QmBuild["settings"]): {
  drafted: QmSettingsModule[];
  rest: QmSettingsModule[];
} {
  const touched = new Set((settings ?? []).map((c) => c.module as string));
  return {
    drafted: QM_SETTINGS_MODULES.filter((m) => touched.has(m)),
    rest: QM_SETTINGS_MODULES.filter((m) => !touched.has(m)),
  };
}

/** "14 s", "1 min 20 s": how long a reply took. */
export function tookText(ms: number): string | null {
  const s = Math.round(ms / 1000);
  // Longer than a request can run: the clocks or the thread don't line up, so say nothing.
  if (s < 1 || s > 900) return null;
  if (s < 60) return `${s} s`;
  return s % 60 ? `${Math.floor(s / 60)} min ${s % 60} s` : `${s / 60} min`;
}

/** What a draft is now: its own id, or the id of the version that replaced it, and so on. */
export function currentVersion(
  build: Pick<QmBuild, "id" | "status" | "error"> | undefined,
  builds: readonly Pick<QmBuild, "id" | "status" | "error" | "version">[],
): string | undefined {
  let at = build;
  for (let left = builds.length; at && left > 0; left--) {
    const next = at.status === "cancelled" ? /^Replaced by v(\d+)\./.exec(at.error ?? "") : null;
    if (!next) return at.id;
    at = builds.find((b) => b.version === Number(next[1]));
  }
  return at?.id;
}
