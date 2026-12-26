"use server";

import { randomInt } from "node:crypto";
import {
  addTicketNote,
  applySettingsChange,
  checkTicketOptions,
  checkTicketPanels,
  entitlements,
  getGuildPlan,
  getTicketByNumber,
  getTicketConfig,
  getTicketPanelPost,
  newId,
  parseEmoji,
  TICKET_LIMITS,
  TICKET_PANEL_PRESETS,
  type TicketPanel,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { getServerLayout, listGuildEmojis, listGuildRoles, listTextChannels } from "@/lib/discord";
import { flashBack } from "@/lib/flash";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Ticket setup and staff notes. Each action re-checks access for the server in the
 * form, re-reads the plan, and validates with the same checkers the bot uses. Roles
 * and channels must belong to this server.
 */

/** A popup gets the answer in place; a plain post goes back to Panels with that one open. */
const back = (form: FormData, guildId: string, outcome: Outcome, open = "") =>
  answer(form, `/servers/${guildId}/parley`, outcome, `?tab=panels${open ? `&edit=${open}` : ""}`);

async function load(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "parley");
  if (!access) redirect("/servers");
  const db = await getDb();
  const [config, plan] = await Promise.all([
    getTicketConfig(db, access.guild.id),
    getGuildPlan(db, access.guild.id),
  ]);
  return { ...access, ent: entitlements(plan), config };
}

type Ctx = Awaited<ReturnType<typeof load>>;

async function savePanels(form: FormData, ctx: Ctx, next: unknown[], ok: string, open = "") {
  const checked = checkTicketPanels(next, ctx.ent, ctx.config.panels);
  if (!checked.ok) return back(form, ctx.guild.id, { error: checked.error }, open);
  const result = await applySettingsChange(await getDb(), {
    guildId: ctx.guild.id,
    module: "tickets",
    patch: { panels: checked.value },
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return back(
      form,
      ctx.guild.id,
      result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." },
      open,
    );
  return back(form, ctx.guild.id, { ok, changeId: result.change.id }, open);
}

const crypto01 = () => randomInt(0, 1_000_000) / 1_000_000;

export async function addPanel(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const preset = TICKET_PANEL_PRESETS[String(form.get("preset") ?? "")];
  if (!preset) return back(form, ctx.guild.id, { error: "Pick a starting point." });
  const name = String(form.get("name") ?? "").trim() || preset.name;
  const panel: TicketPanel = {
    id: newId(crypto01),
    name,
    card: preset.card,
    topics: preset.topics.map((label) => ({
      id: newId(crypto01),
      label,
      emoji: null,
      questions: [],
    })),
  };
  return savePanels(
    form,
    ctx,
    [...ctx.config.panels, panel],
    `Added ${name}. Check its topics, then post it.`,
    panel.id,
  );
}

export async function savePanel(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  let panel: TicketPanel;
  try {
    panel = JSON.parse(String(form.get("panel") ?? "")) as TicketPanel;
  } catch {
    return back(form, ctx.guild.id, { error: "That form wasn't valid. Refresh and try again." });
  }
  const id = typeof panel?.id === "string" ? panel.id : "";
  if (!ctx.config.panels.some((p) => p.id === id))
    return back(form, ctx.guild.id, { error: "That panel was removed. Refresh and try again." });
  const emojiIds = new Set((await listGuildEmojis(ctx.guild.id).catch(() => [])).map((e) => e.id));
  for (const t of Array.isArray(panel.topics) ? panel.topics : []) {
    const e = typeof t?.emoji === "string" ? parseEmoji(t.emoji) : null;
    if (e?.kind === "custom" && !emojiIds.has(e.id))
      return back(form, ctx.guild.id, { error: "Use emoji from this server." }, id);
  }
  const next = ctx.config.panels.map((p) => (p.id === id ? panel : p));
  const name = typeof panel.name === "string" ? panel.name.trim() : "the panel";
  const posted = await getTicketPanelPost(await getDb(), ctx.guild.id, id);
  return savePanels(
    form,
    ctx,
    next,
    posted ? `Saved ${name}. Update it in Discord to show the change.` : `Saved ${name}.`,
    id,
  );
}

export async function removePanel(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("panelId") ?? "");
  const gone = ctx.config.panels.find((p) => p.id === id);
  if (!gone) return back(form, ctx.guild.id, { error: "That panel was already removed." });
  return savePanels(
    form,
    ctx,
    ctx.config.panels.filter((p) => p.id !== id),
    `Removed ${gone.name}. Its buttons in Discord stop working; undo it from Settings history.`,
  );
}

/**
 * Who handles tickets, where they open and what happens when one closes. Each switch or popup
 * sends only its own fields (`_fields`); the rest stay as they are.
 */
export async function saveTicketOptions(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const reply = (o: Outcome) => answer(form, `/servers/${ctx.guild.id}/parley`, o, "?tab=setup");
  const [roles, channels, layout] = await Promise.all([
    listGuildRoles(ctx.guild.id).catch(() => null),
    listTextChannels(ctx.guild.id).catch(() => null),
    getServerLayout(ctx.guild.id).catch(() => null),
  ]);
  if (!roles || !channels || !layout) return reply({ error: "Discord didn't answer. Try again." });
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const was = ctx.config;
  const flag = (k: "pingStaff" | "autoAssign" | "modmail" | "ratings") =>
    take(k) ? form.get(k) === "on" : was[k];
  const raw = {
    staffRoleIds: take("staffRoleIds") ? form.getAll("staffRoleIds").map(String) : was.staffRoleIds,
    parentId: take("parentId") ? String(form.get("parentId") ?? "") || null : was.parentId,
    logChannelId: take("logChannelId")
      ? String(form.get("logChannelId") ?? "") || null
      : was.logChannelId,
    maxOpen: take("maxOpen") ? Number(form.get("maxOpen")) : was.maxOpen,
    pingStaff: flag("pingStaff"),
    autoAssign: flag("autoAssign"),
    modmail: flag("modmail"),
    ratings: flag("ratings"),
    replyTargetMinutes: take("replyTargetMinutes")
      ? Number(form.get("replyTargetMinutes") ?? was.replyTargetMinutes)
      : was.replyTargetMinutes,
  };
  const roleIds = new Set(roles.filter((r) => !r.managed).map((r) => r.id));
  if (take("staffRoleIds") && !raw.staffRoleIds.every((id) => roleIds.has(id)))
    return reply({ error: "Pick staff roles from this server's list." });
  if (take("parentId") && raw.parentId && !layout.categories.some((c) => c.id === raw.parentId))
    return reply({ error: "Pick a category from this server's list." });
  if (take("logChannelId") && raw.logChannelId && !channels.some((c) => c.id === raw.logChannelId))
    return reply({ error: "Pick a log channel from this server's list." });
  const checked = checkTicketOptions(raw, ctx.ent, ctx.config);
  if (!checked.ok) return reply({ error: checked.error });
  const result = await applySettingsChange(await getDb(), {
    guildId: ctx.guild.id,
    module: "tickets",
    patch: checked.value,
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return reply(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return reply({ ok: "Saved. New tickets use it.", changeId: result.change.id });
}

/** A staff note on a ticket. Only the dashboard shows it; the member never sees it. */
export async function addNote(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "parley");
  if (!access) redirect("/servers");
  const number = Number(form.get("number"));
  const path = `/servers/${access.guild.id}/parley/${number}`;
  const db = await getDb();
  const ticket = Number.isInteger(number)
    ? await getTicketByNumber(db, access.guild.id, number)
    : null;
  if (!ticket)
    return flashBack(`/servers/${access.guild.id}/parley`, { error: "That ticket was removed." });
  const body = String(form.get("body") ?? "").trim();
  if (!body) return flashBack(path, { error: "Write the note first." }, "#notes");
  if (body.length > TICKET_LIMITS.note)
    return flashBack(path, { error: `Notes can be ${TICKET_LIMITS.note} characters.` }, "#notes");
  await addTicketNote(db, {
    ticketId: ticket.id,
    guildId: access.guild.id,
    authorId: access.session.userId,
    authorName: access.session.username,
    body,
  });
  return flashBack(path, { ok: "Note added. Only staff on the dashboard see it." }, "#notes");
}
