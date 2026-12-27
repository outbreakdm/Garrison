import type {
  QmEdit,
  QmEditPayload,
  QmHandFields,
  QmOperation,
  QmOrder,
  QmSettingChange,
} from "@garrison/db";
import { QM_ROLE_PERMISSION_KEYS } from "@garrison/db";
import { asAiEdits, MAX_DELETES, validateEdits } from "./edits.js";
import { displayName, MAX_PRIVATE_ROLES } from "./names.js";
import type { ServerSnapshot } from "./plan.js";

/**
 * Hand changes from the AI assistant's Your server panel: add, rename, set up, move, reorder
 * and delete channels, categories and roles. No AI runs. Each change goes into the person's
 * waiting draft as a QmOperation, QmEdit or QmOrder marked `by: "admin"`, so it costs no supplies, shares
 * the draft's preview, Apply and Undo, and survives an AI redraft (keepHandChanges). Checked
 * here against the server as the bot sees it; the build checks everything again when applied.
 */

/** The most hand changes one draft carries, for Discord's rate limits. */
export const MAX_HAND_CHANGES = 50;
/** Discord's limit on channels in one category. */
const CATEGORY_LIMIT = 50;

export interface HandDraft {
  plan: QmOperation[];
  edits: QmEdit[];
  orders: QmOrder[];
}

export type HandResult = ({ ok: true; message: string } & HandDraft) | { ok: false; error: string };

const TEXTISH = new Set(["text", "announcement", "forum", "media"]);

/**
 * A text channel's name as Discord takes it: lowercase, no spaces, letters, numbers, - and _,
 * and emoji (many servers start names with one).
 */
export function handChannelName(raw: string) {
  const kept =
    raw
      .normalize("NFKC")
      .toLowerCase()
      .replace(/\s+/g, "-")
      // Emoji may be joined (ZWJ) or carry a variation selector, so they're kept piece by piece.
      .match(/\p{L}|\p{N}|\p{Extended_Pictographic}|\u{200D}|\u{FE0F}|[_-]/gu)
      ?.join("") ?? "";
  return kept
    .replace(/-{2,}/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 100);
}

type Found =
  | { at: "channel"; id: string; name: string; parent: string | null; textish: boolean }
  | { at: "category"; id: string; name: string }
  | { at: "role"; id: string; name: string; movable: boolean }
  | { at: "op"; op: QmOperation };

/** What `target` is: something in the server, or something the draft makes (by ref). */
function find(target: string, draft: HandDraft, server: ServerSnapshot): Found | null {
  const op = draft.plan.find((o) => o.ref === target);
  if (op) return { at: "op", op };
  const ch = server.channels?.find((c) => c.id === target);
  if (ch)
    return {
      at: "channel",
      id: ch.id,
      name: ch.name,
      parent: ch.parentId,
      textish: TEXTISH.has(ch.kind ?? "text"),
    };
  const cat = server.categories.find((c) => c.id === target);
  if (cat) return { at: "category", id: cat.id, name: cat.name };
  const role = server.roles.find((r) => r.id === target && r.id !== server.everyoneId);
  if (role) return { at: "role", id: role.id, name: role.name, movable: Boolean(role.movable) };
  return null;
}

const editKind = { channel: "edit_channel", category: "edit_category", role: "edit_role" } as const;

/** An edit that only says what it is changes nothing. */
const empty = (e: QmEdit) =>
  Object.entries(e).every(([k, v]) => ["kind", "id", "was", "by"].includes(k) || v === undefined);

/** Set (or with `undefined`, clear) one field of an existing item's edit, made by hand. */
function setField(
  edits: QmEdit[],
  item: { kind: QmEdit["kind"]; id: string; was: string },
  field: keyof QmHandFields,
  value: QmHandFields[keyof QmHandFields],
): QmEdit[] {
  const at = edits.findIndex((e) => e.id === item.id && e.kind === item.kind);
  // Its name as it is now: touching an item again after a rename in Discord catches up.
  const base: QmEdit =
    at >= 0 ? { ...(edits[at] as QmEdit), was: item.was } : { ...item, by: "admin" };
  if (value === undefined) delete base[field];
  else (base as unknown as Record<string, unknown>)[field] = value;
  const rest = edits.filter((_, i) => i !== at);
  if (empty(base)) return rest;
  if (at < 0) return [...rest, base];
  const out = [...edits];
  out[at] = base;
  return out;
}

const handCount = (d: HandDraft) =>
  [...d.plan, ...d.edits, ...d.orders].filter((x) => x.by === "admin").length;

const deleted = (d: HandDraft, id: string) =>
  d.edits.some((e) => e.id === id && e.kind.startsWith("delete_"));

/** Where a channel sits once the draft is built: its category id or ref, or null. */
function parentAfter(id: string, d: HandDraft, server: ServerSnapshot) {
  const op = d.plan.find((o) => o.ref === id);
  if (op) return op.parent;
  const moved = d.edits.find((e) => e.id === id && e.kind === "edit_channel" && "parent" in e);
  if (moved) return moved.parent ?? null;
  return server.channels?.find((c) => c.id === id)?.parentId ?? null;
}

/** What an item is set to in Discord now, so setting it back to that is no change at all. */
export type HandNow = Omit<QmHandFields, "name" | "parent" | "access">;

const isChannelOp = (o: QmOperation) =>
  o.kind === "create_text_channel" || o.kind === "create_voice_channel";

/** How many channels a category ends up with, leaving one out. */
const filledIn = (to: string, d: HandDraft, server: ServerSnapshot, except?: string) =>
  [...(server.channels ?? []).map((c) => c.id), ...d.plan.filter(isChannelOp).map((o) => o.ref)]
    .filter((x) => x !== except && !deleted(d, x))
    .filter((x) => parentAfter(x, d, server) === to).length;

/** Roles a channel can be opened to: real ones, or ones the draft makes. */
function rolesOk(list: string[], d: HandDraft, server: ServerSnapshot) {
  return (
    list.length <= MAX_PRIVATE_ROLES &&
    list.every(
      (r) =>
        d.plan.some((o) => o.ref === r && o.kind === "create_role") ||
        (!deleted(d, r) &&
          server.roles.some((x) => x.id === r && !x.managed && x.id !== server.everyoneId)),
    )
  );
}

/** Apply one hand change to a draft (empty when there's none), or say why it can't be done. */
export function applyHandChange(
  draft: HandDraft,
  change: Exclude<QmEditPayload, { change: "settings" }>,
  server: ServerSnapshot,
  now: HandNow = {},
): HandResult {
  const d: HandDraft = {
    plan: [...draft.plan],
    edits: [...draft.edits],
    orders: [...draft.orders],
  };
  const result = (message: string): HandResult =>
    handCount(d) > MAX_HAND_CHANGES
      ? {
          ok: false,
          error: `A draft holds ${MAX_HAND_CHANGES} changes made by hand. Apply this one first.`,
        }
      : { ok: true, message, ...d };

  if (change.change === "rename") {
    const it = find(change.target, d, server);
    if (!it) return { ok: false, error: "That isn't in the server or the draft anymore." };
    if (it.at !== "op" && deleted(d, it.id))
      return { ok: false, error: "This draft deletes that, so it can't be renamed." };
    if (it.at === "role" && !it.movable)
      return {
        ok: false,
        error: `Garrison can't rename @${it.name}: it has staff powers, belongs to a bot, or sits above Garrison's role. Rename it in Server Settings → Roles.`,
      };
    const textish =
      it.at === "op" ? it.op.kind === "create_text_channel" : it.at === "channel" && it.textish;
    const name = textish ? handChannelName(change.name) : displayName(change.name, 100);
    if (!name) return { ok: false, error: "That name is empty once cleaned up." };
    if (it.at === "op") {
      const at = d.plan.indexOf(it.op);
      d.plan[at] = { ...it.op, name };
      return result(`Renamed the new ${it.op.name} to ${name} in the draft.`);
    }
    d.edits = setField(
      d.edits,
      { kind: editKind[it.at], id: it.id, was: it.name },
      "name",
      name === it.name ? undefined : name,
    );
    return result(
      name === it.name
        ? `${it.name} keeps its name.`
        : `Renamed ${it.name} to ${name} in the draft.`,
    );
  }

  if (change.change === "move") {
    const it = find(change.target, d, server);
    const isChannel =
      it?.at === "channel" ||
      (it?.at === "op" &&
        (it.op.kind === "create_text_channel" || it.op.kind === "create_voice_channel"));
    if (!it || !isChannel) return { ok: false, error: "Only channels move between categories." };
    const id = it.at === "op" ? it.op.ref : (it as { id: string }).id;
    if (it.at !== "op" && deleted(d, id))
      return { ok: false, error: "This draft deletes that channel, so it can't move." };
    const to = change.parent;
    if (to !== null) {
      const cat = find(to, d, server);
      const ok = cat?.at === "category" || (cat?.at === "op" && cat.op.kind === "create_category");
      if (!ok || deleted(d, to))
        return { ok: false, error: "That category isn't in the server or the draft." };
      const filled = [
        ...(server.channels ?? []).map((c) => c.id),
        ...d.plan
          .filter((o) => o.kind !== "create_category" && o.kind !== "create_role")
          .map((o) => o.ref),
      ].filter((x) => x !== id && !deleted(d, x) && parentAfter(x, d, server) === to).length;
      if (filled >= CATEGORY_LIMIT)
        return { ok: false, error: `Discord allows ${CATEGORY_LIMIT} channels in a category.` };
    }
    const from = parentAfter(id, d, server);
    if (it.at === "op") {
      const at = d.plan.indexOf(it.op);
      d.plan[at] = { ...it.op, parent: to };
    } else {
      const now = server.channels?.find((c) => c.id === id)?.parentId ?? null;
      d.edits = setField(
        d.edits,
        { kind: "edit_channel", id, was: (it as { name: string }).name },
        "parent",
        to === now ? undefined : to,
      );
    }
    // An order of the category it left can't list it anymore.
    if (from !== to)
      d.orders = d.orders.flatMap((o) => {
        if (o.scope !== "channels" || o.parent !== from || !o.items.includes(id)) return [o];
        const keep = o.items.map((x, i) => [x, o.names[i] ?? x] as const).filter(([x]) => x !== id);
        return keep.length < 2
          ? []
          : [{ ...o, items: keep.map(([x]) => x), names: keep.map(([, n]) => n) }];
      });
    return result("Moved it in the draft.");
  }

  if (change.change === "create") {
    const { kind } = change;
    const role = kind === "create_role";
    const name =
      kind === "create_text_channel"
        ? handChannelName(change.name)
        : displayName(change.name, role ? 100 : 90);
    if (!name) return { ok: false, error: "Give it a name with letters or numbers." };
    const parent = kind === "create_category" || role ? null : change.parent;
    if (parent !== null) {
      const cat = find(parent, d, server);
      const fits =
        cat?.at === "category" || (cat?.at === "op" && cat.op.kind === "create_category");
      if (!fits || deleted(d, parent))
        return { ok: false, error: "That category isn't in the server or the draft." };
      if (filledIn(parent, d, server) >= CATEGORY_LIMIT)
        return { ok: false, error: `Discord allows ${CATEGORY_LIMIT} channels in a category.` };
    }
    const making = d.plan.filter((o) => (o.kind === "create_role") === role).length;
    if ((role ? server.roleCount : server.channelCount) + making >= (role ? 250 : 500))
      return { ok: false, error: `Discord allows ${role ? "250 roles" : "500 channels"}.` };
    let n = d.plan.length + 1;
    while (d.plan.some((o) => o.ref === `hand_${n}`)) n++;
    d.plan.push({
      kind,
      ref: `hand_${n}`,
      name,
      parent,
      topic: null,
      slowmodeSeconds: null,
      userLimit: null,
      privateTo: [],
      color: null,
      hoist: false,
      mentionable: false,
      readOnly: false,
      posters: [],
      permissions: [],
      by: "admin",
    });
    return result(`Added ${name} to the draft.`);
  }

  if (change.change === "keep") {
    const had = d.edits.find((e) => e.id === change.target);
    if (!had) return { ok: false, error: "The draft doesn't change that anymore." };
    d.edits = d.edits.filter((e) => e !== had);
    return result(`${had.was} stays as it is.`);
  }

  if (change.change === "delete") {
    const it = find(change.target, d, server);
    if (!it || it.at === "op")
      return { ok: false, error: "That isn't in the server or the draft anymore." };
    if (deleted(d, it.id)) return { ok: false, error: "The draft already deletes that." };
    const uses = d.plan.find((o) =>
      [o.parent, ...o.privateTo, ...(o.posters ?? [])].includes(it.id),
    );
    const leans =
      uses?.name ??
      d.edits.find(
        (e) =>
          e.id !== it.id &&
          [e.parent, ...(e.access?.privateTo ?? []), ...(e.access?.posters ?? [])].includes(it.id),
      )?.was;
    if (leans)
      return { ok: false, error: `The draft uses ${it.name} for ${leans}. Change that first.` };
    if (d.edits.filter((e) => e.kind.startsWith("delete_")).length >= MAX_DELETES)
      return { ok: false, error: `A draft deletes ${MAX_DELETES} things at most.` };
    const gone: QmEdit = { kind: `delete_${it.at}`, id: it.id, was: it.name, by: "admin" };
    const why = refusal(gone, d, server);
    if (why) return { ok: false, error: why };
    d.edits = [...d.edits.filter((e) => e.id !== it.id), gone];
    // Orders can't list what's going, or put the channels of a category that's going in order.
    d.orders = d.orders.flatMap((o) => {
      if (o.parent === it.id) return [];
      if (!o.items.includes(it.id)) return [o];
      const keep = o.items
        .map((x, i) => [x, o.names[i] ?? x] as const)
        .filter(([x]) => x !== it.id);
      return keep.length < 2
        ? []
        : [{ ...o, items: keep.map(([x]) => x), names: keep.map(([, n]) => n) }];
    });
    return result(`${it.name} is deleted when you apply the draft.`);
  }

  if (change.change === "set") {
    const { name, parent, ...rest } = change.fields;
    let at: HandDraft = d;
    // Its name and place first, by the same rules as doing just that.
    if (name !== undefined) {
      const r = applyHandChange(at, { change: "rename", target: change.target, name }, server);
      if (!r.ok) return r;
      at = r;
    }
    if (parent !== undefined && parent !== parentAfter(change.target, at, server)) {
      const r = applyHandChange(at, { change: "move", target: change.target, parent }, server);
      if (!r.ok) return r;
      at = r;
    }
    d.plan = [...at.plan];
    d.edits = [...at.edits];
    d.orders = [...at.orders];
    const it = find(change.target, d, server);
    if (!it) return { ok: false, error: "That isn't in the server or the draft anymore." };
    const { access } = rest;
    if (access && (!rolesOk(access.privateTo, d, server) || !rolesOk(access.posters, d, server)))
      return {
        ok: false,
        error: `Pick up to ${MAX_PRIVATE_ROLES} of the server's own roles, not a bot's.`,
      };
    const limits: [number | undefined, number, string][] = [
      [rest.slowmodeSeconds, 21_600, "Slow mode is 6 hours at most."],
      [rest.userLimit, 99, "A voice room holds 99 people at most."],
      [rest.color, 0xffffff, "That color isn't valid."],
    ];
    for (const [v, max, error] of limits)
      if (v !== undefined && (!Number.isInteger(v) || v < 0 || v > max))
        return { ok: false, error };

    const can = new Set<string>(server.grantable ?? QM_ROLE_PERMISSION_KEYS);
    if (it.at === "op") {
      const op: QmOperation = { ...it.op };
      const text = op.kind === "create_text_channel";
      if (rest.topic !== undefined && text) op.topic = displayName(rest.topic, 300) || null;
      if (rest.slowmodeSeconds !== undefined && text)
        op.slowmodeSeconds = rest.slowmodeSeconds || null;
      if (rest.userLimit !== undefined && op.kind === "create_voice_channel")
        op.userLimit = rest.userLimit || null;
      if (access && isChannelOp(op)) {
        op.privateTo = access.privateTo;
        op.readOnly = access.readOnly;
        op.posters = access.readOnly ? access.posters : [];
      }
      if (op.kind === "create_role") {
        if (rest.color !== undefined) op.color = rest.color || null;
        if (rest.hoist !== undefined) op.hoist = rest.hoist;
        if (rest.mentionable !== undefined) op.mentionable = rest.mentionable;
        if (rest.permissions) op.permissions = rest.permissions.filter((p) => can.has(p));
      }
      d.plan[d.plan.indexOf(it.op)] = op;
      return result(`Changed the new ${op.name} in the draft.`);
    }
    if (deleted(d, it.id))
      return { ok: false, error: "This draft deletes that, so it can't be changed." };
    if (it.at === "role" && !it.movable)
      return {
        ok: false,
        error: `Garrison can't change @${it.name}: it has staff powers, belongs to a bot, or sits above Garrison's role.`,
      };
    const item = { kind: editKind[it.at], id: it.id, was: it.name };
    for (const [field, value] of Object.entries(rest) as [
      keyof typeof rest,
      QmHandFields[keyof QmHandFields],
    ][]) {
      if (value === undefined) continue;
      const clean = field === "topic" ? displayName(String(value), 1000) : value;
      const same =
        field === "permissions"
          ? sameJson([...(value as string[])].sort(), [...(now.permissions ?? [])].sort())
          : field !== "access" && (now[field] ?? (field === "topic" ? "" : 0)) === clean;
      d.edits = setField(
        d.edits,
        item,
        field,
        field === "access" && access && !access.readOnly
          ? { ...access, posters: [] }
          : same
            ? undefined
            : clean,
      );
    }
    // The same rules as the AI's edits: what each kind of item can have.
    const edit = d.edits.find((e) => e.id === it.id);
    const why = edit ? refusal(edit, d, server) : null;
    if (why) return { ok: false, error: why };
    return result(edit ? `Changed ${it.name} in the draft.` : `${it.name} stays as it is.`);
  }

  // A new order for one list.
  const { scope, parent } = change;
  const items = change.items;
  if (items.length < 2 || new Set(items).size !== items.length)
    return { ok: false, error: "An order needs two or more different items." };
  const names: string[] = [];
  for (const x of items) {
    const it = find(x, d, server);
    const fits =
      scope === "categories"
        ? it?.at === "category" || (it?.at === "op" && it.op.kind === "create_category")
        : scope === "roles"
          ? (it?.at === "role" && it.movable) || (it?.at === "op" && it.op.kind === "create_role")
          : (it?.at === "channel" ||
              (it?.at === "op" &&
                (it.op.kind === "create_text_channel" || it.op.kind === "create_voice_channel"))) &&
            parentAfter(x, d, server) === parent;
    if (!it || !fits || deleted(d, x))
      return {
        ok: false,
        error:
          scope === "roles"
            ? "Only roles below Garrison's own, without staff powers, can be put in a new order."
            : "That order lists something that isn't in that list anymore.",
      };
    names.push(it.at === "op" ? it.op.name : it.name);
  }
  if (scope === "channels" && parent === null)
    return { ok: false, error: "Channels outside a category keep Discord's order." };
  const order: QmOrder = {
    scope,
    parent: scope === "channels" ? parent : null,
    items,
    names,
    by: "admin",
  };
  const at = d.orders.findIndex((o) => o.scope === order.scope && o.parent === order.parent);
  if (at >= 0) d.orders[at] = order;
  else d.orders.push(order);
  return result(
    `Put the ${scope === "channels" ? "channels" : scope} in a new order in the draft.`,
  );
}

/** Why the build's own rules would refuse one edit, or null. */
function refusal(edit: QmEdit, d: HandDraft, server: ServerSnapshot): string | null {
  // Its name is already clean (with its emoji, which the AI's own names don't carry).
  const { name: _, ...rest } = edit;
  if (empty(rest) && !edit.kind.startsWith("delete_")) return null;
  const errors: string[] = [];
  validateEdits(asAiEdits([rest]), server, d.plan, errors);
  return errors[0]?.replace(/^Edit 1: /, "").replace(/^./, (c) => c.toUpperCase()) ?? null;
}

/** Hand-made settings for one module in a draft: the module's entries, checked, in place. */
export function withModuleSettings(
  settings: QmSettingChange[],
  module: string,
  /** What the module's settings in the draft come to, from checkQmSettings. */
  changes: QmSettingChange[],
  /** The fields just set by hand. */
  touched: string[],
): QmSettingChange[] {
  const had = new Map(settings.filter((c) => c.module === module).map((c) => [c.field, c]));
  return [
    ...settings.filter((c) => c.module !== module),
    ...changes.map((c): QmSettingChange => {
      const was = had.get(c.field);
      // One the AI set and nobody touched keeps its cost; everything else here is by hand.
      return was && !was.by && !touched.includes(c.field) ? c : { ...c, by: "admin" };
    }),
  ];
}

const sameJson = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/**
 * An AI redraft of a draft that had hand changes keeps them: what a hand set wins over the
 * AI's for that field, a hand order replaces the AI's for that list, and the rest of the
 * AI's draft stays. Changes the redraft deletes or no longer allows are dropped. Whatever is
 * still as a hand left it keeps its mark, so it stays free.
 */
export function keepHandChanges<T extends HandDraft & { settings?: QmSettingChange[] }>(
  before: Partial<HandDraft> &
    Pick<HandDraft, "edits" | "orders"> & { settings?: QmSettingChange[] },
  next: T,
): HandDraft & { settings: QmSettingChange[] } {
  const handOps = new Set((before.plan ?? []).filter((o) => o.by === "admin").map((o) => o.ref));
  const plan = next.plan.map((o) => (handOps.has(o.ref) ? { ...o, by: "admin" as const } : o));
  const settings = (next.settings ?? []).map((c) =>
    (before.settings ?? []).some(
      (b) =>
        b.by === "admin" && b.module === c.module && b.field === c.field && sameJson(b.to, c.to),
    )
      ? { ...c, by: "admin" as const }
      : c,
  );
  // Refs the redraft still makes; an id is a Discord snowflake.
  const known = (x: string) => /^\d{17,20}$/.test(x) || next.plan.some((o) => o.ref === x);
  let edits = [...next.edits];
  for (const h of before.edits.filter((e) => e.by === "admin")) {
    // A deletion is never put back once the redraft leaves it out: the admin may have asked for
    // the channel to stay. One that's still there keeps its mark.
    const goes = edits.findIndex((e) => e.id === h.id && e.kind.startsWith("delete_"));
    if (goes >= 0 || h.kind.startsWith("delete_")) {
      if (goes >= 0 && h.kind.startsWith("delete_")) edits[goes] = h;
      continue;
    }
    if (h.parent && !known(h.parent)) continue;
    const at = edits.findIndex((e) => e.id === h.id && e.kind === h.kind);
    if (at < 0) edits.push(h);
    else {
      const { by: _, ...set } = h;
      const merged: QmEdit = { ...(edits[at] as QmEdit), ...set };
      // Nothing of the AI's in it: it's still only what the hand did, and still free.
      const only = Object.keys(merged).every((k) => k in h);
      edits = edits.map((e, i) => (i === at ? (only ? h : merged) : e));
    }
  }
  const gone = new Set(edits.filter((e) => e.kind.startsWith("delete_")).map((e) => e.id));
  const orders = [...next.orders];
  for (const h of before.orders.filter((o) => o.by === "admin")) {
    const stale = h.items.some((x) => gone.has(x) || !known(x));
    if (stale || (h.parent && (gone.has(h.parent) || !known(h.parent)))) continue;
    const at = orders.findIndex((o) => o.scope === h.scope && o.parent === h.parent);
    if (at >= 0) orders[at] = h;
    else orders.push(h);
  }
  return { plan, settings, edits, orders };
}
