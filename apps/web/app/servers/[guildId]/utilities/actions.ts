"use server";

import { randomInt } from "node:crypto";
import {
  applySettingsChange,
  type ClearRule,
  checkClearRules,
  checkStickies,
  entitlements,
  getGuildPlan,
  getUtilitySettings,
  newId,
  readClearRules,
  readStickies,
  type Sticky,
  UTILITY_LIMITS,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Role and channel tools (packages/db utilities.ts). Each edit re-checks access and the
 * plan, keeps channels and roles to this server's, checks the whole list, and saves through
 * Settings history.
 */

const crypto01 = () => randomInt(0, 1_000_000) / 1_000_000;

async function load(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "utilities");
  if (!access) redirect("/servers");
  const db = await getDb();
  const [s, plan] = await Promise.all([
    getUtilitySettings(db, access.guild.id),
    getGuildPlan(db, access.guild.id),
  ]);
  return {
    ...access,
    db,
    ent: entitlements(plan),
    settings: s,
    stickies: readStickies(s.stickies),
    clearing: readClearRules(s.clearing),
  };
}
type Ctx = Awaited<ReturnType<typeof load>>;

const back = (form: FormData, guildId: string, outcome: Outcome, anchor: string) =>
  answer(form, `/servers/${guildId}/utilities`, outcome, `#${anchor}`);

async function save(
  form: FormData,
  ctx: Ctx,
  patch: Record<string, unknown>,
  ok: string,
  anchor: string,
): Promise<AutoResult> {
  const result = await applySettingsChange(ctx.db, {
    guildId: ctx.guild.id,
    module: "utilities",
    patch,
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return back(
      form,
      ctx.guild.id,
      result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." },
      anchor,
    );
  return back(form, ctx.guild.id, { ok, changeId: result.change.id }, anchor);
}

async function channelProblem(guildId: string, channelId: string) {
  const channels = await listTextChannels(guildId).catch(() => null);
  if (!channels) return "Discord didn't answer. Try again.";
  if (!channels.some((c) => c.id === channelId)) return "Pick a channel from this server's list.";
  return null;
}

/** Roles back on rejoin: its switch, and the roles left out from a popup (`_fields`). */
export async function saveRestore(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const reply = (outcome: Outcome) =>
    answer(form, `/servers/${ctx.guild.id}/utilities`, outcome, "#rejoin");
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const restoreRoles = take("restoreRoles")
    ? form.get("restoreRoles") === "on"
    : ctx.settings.restoreRoles;
  const skip = take("restoreSkipRoleIds")
    ? [...new Set(form.getAll("restoreSkipRoleIds").map(String).filter(Boolean))]
    : ctx.settings.restoreSkipRoleIds;
  if (skip.length > UTILITY_LIMITS.skipRoles)
    return reply({ error: `Skip up to ${UTILITY_LIMITS.skipRoles} roles.` });
  if (take("restoreSkipRoleIds") && skip.length) {
    const roles = await listGuildRoles(ctx.guild.id).catch(() => null);
    if (!roles) return reply({ error: "Discord didn't answer. Try again." });
    if (!skip.every((id) => roles.some((r) => r.id === id)))
      return reply({ error: "Pick roles from this server's list." });
  }
  const result = await applySettingsChange(ctx.db, {
    guildId: ctx.guild.id,
    module: "utilities",
    patch: { restoreRoles, restoreSkipRoleIds: skip },
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return reply(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return reply({
    ok: restoreRoles
      ? "Saved. Members who leave from now on get their roles back when they rejoin."
      : "Saved. Roles back on rejoin is off.",
    changeId: result.change.id,
  });
}

export async function saveSticky(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("id") ?? "");
  const was = ctx.stickies.find((s) => s.id === id);
  const channelId = String(form.get("channelId") ?? "");
  const problem = await channelProblem(ctx.guild.id, channelId);
  if (problem) return back(form, ctx.guild.id, { error: problem }, "stickies");
  const next: Sticky = {
    id: was?.id ?? newId(crypto01),
    channelId,
    text: String(form.get("text") ?? ""),
    enabled: form.get("enabled") !== "off",
  };
  const list = was
    ? ctx.stickies.map((s) => (s.id === was.id ? next : s))
    : [...ctx.stickies, next];
  const checked = checkStickies(list, ctx.ent, ctx.stickies);
  if (!checked.ok) return back(form, ctx.guild.id, { error: checked.error }, "stickies");
  return save(
    form,
    ctx,
    { stickies: checked.value },
    was ? "Saved the sticky message." : "Added. Garrison posts it after the next message there.",
    "stickies",
  );
}

export async function removeSticky(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("id") ?? "");
  if (!ctx.stickies.some((s) => s.id === id))
    return back(form, ctx.guild.id, { error: "That sticky was already removed." }, "stickies");
  return save(
    form,
    ctx,
    { stickies: ctx.stickies.filter((s) => s.id !== id) },
    "Removed. Its last post stays in the channel; delete it there if you like.",
    "stickies",
  );
}

export async function saveClearing(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("id") ?? "");
  const was = ctx.clearing.find((c) => c.id === id);
  const channelId = String(form.get("channelId") ?? "");
  const problem = await channelProblem(ctx.guild.id, channelId);
  if (problem) return back(form, ctx.guild.id, { error: problem }, "clearing");
  const amount = Number(form.get("amount") ?? 0);
  const unit = form.get("unit") === "days" ? 24 : 1;
  const next: ClearRule = {
    id: was?.id ?? newId(crypto01),
    channelId,
    hours: Math.round(amount * unit),
    keepPinned: form.get("keepPinned") === "on",
    enabled: form.get("enabled") !== "off",
  };
  const list = was
    ? ctx.clearing.map((c) => (c.id === was.id ? next : c))
    : [...ctx.clearing, next];
  const checked = checkClearRules(list, ctx.ent, ctx.clearing);
  if (!checked.ok) return back(form, ctx.guild.id, { error: checked.error }, "clearing");
  return save(
    form,
    ctx,
    { clearing: checked.value },
    was
      ? "Saved the self-clearing channel."
      : "Added. Garrison clears it every 10 minutes; it needs Manage Messages there.",
    "clearing",
  );
}

export async function removeClearing(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("id") ?? "");
  if (!ctx.clearing.some((c) => c.id === id))
    return back(form, ctx.guild.id, { error: "That one was already removed." }, "clearing");
  return save(
    form,
    ctx,
    { clearing: ctx.clearing.filter((c) => c.id !== id) },
    "Removed. That channel's messages stay from now on.",
    "clearing",
  );
}
