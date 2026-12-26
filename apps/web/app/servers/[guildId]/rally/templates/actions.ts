"use server";

import { randomInt } from "node:crypto";
import {
  applySettingsChange,
  checkTemplates,
  getGuildPlan,
  getRallyTemplates,
  newTemplateId,
  type RallyTemplate,
  TEMPLATE_PRESETS,
} from "@garrison/db";
import { redirect } from "next/navigation";
import type { AutoResult } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listNotifiableRoles, listTextChannels } from "@/lib/discord";
import { flashBack } from "@/lib/flash";
import { answer, type Outcome } from "@/lib/outcome";
import { templateFromForm, upsertTemplate } from "@/lib/rally-templates";
import { checkGuildAccess } from "@/lib/session";

/**
 * Rally template edits. Each action re-checks access for the server in the
 * form, re-reads the plan, and validates the whole list with the same checker
 * the bot uses. Channels and roles must belong to this server.
 */

const back = (guildId: string, outcome: { ok: string } | { error: string }) =>
  flashBack(`/servers/${guildId}/rally`, outcome, "?tab=templates");

async function load(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "rally");
  if (!access) redirect("/servers");
  const db = await getDb();
  const [raw, plan] = await Promise.all([
    getRallyTemplates(db, access.guild.id),
    getGuildPlan(db, access.guild.id),
  ]);
  // The stored list is checked with the widest rules so a downgrade doesn't lock editing.
  const current = checkTemplates(raw, "pro");
  return { ...access, plan, templates: current.ok ? current.value : [] };
}

/** The popup's answer: it stays open on a refusal, and offers Undo once saved. */
const reply = (form: FormData, guildId: string, outcome: Outcome) =>
  answer(form, `/servers/${guildId}/rally`, outcome, "?tab=templates");

async function save(
  ctx: Awaited<ReturnType<typeof load>>,
  next: unknown[],
  ok: string,
): Promise<Outcome> {
  const checked = checkTemplates(next, ctx.plan);
  if (!checked.ok) return { error: checked.error };
  const result = await applySettingsChange(await getDb(), {
    guildId: ctx.guild.id,
    module: "rally",
    patch: { templates: checked.value },
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." };
  return { ok, changeId: result.change.id };
}

const crypto01 = () => randomInt(0, 1_000_000) / 1_000_000;

export async function addTemplate(form: FormData) {
  const ctx = await load(form);
  const preset = TEMPLATE_PRESETS[String(form.get("preset") ?? "")];
  if (!preset) return back(ctx.guild.id, { error: "Pick a starting point." });
  const name = String(form.get("name") ?? "").trim() || preset.name;
  const t: RallyTemplate = {
    ...preset,
    name,
    id: newTemplateId(crypto01),
    channelIds: [],
    notifyRoleId: null,
    isDefault: ctx.templates.length === 0,
  };
  const outcome = await save(ctx, [...ctx.templates, t], `Added ${name}.`);
  if (outcome === "unchanged" || "error" in outcome)
    return back(ctx.guild.id, outcome === "unchanged" ? { error: "Nothing changed." } : outcome);
  // Straight into its editor: a preset is only a starting point.
  return flashBack(
    `/servers/${ctx.guild.id}/rally`,
    { ok: outcome.ok },
    `?tab=templates&edit=${t.id}`,
  );
}

export async function saveTemplate(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const t = templateFromForm(form);
  if (!ctx.templates.some((x) => x.id === t.id))
    return reply(form, ctx.guild.id, {
      error: "That template was removed. Refresh and try again.",
    });
  const channelIds = t.channelIds as string[];
  const roleId = t.notifyRoleId as string | null;
  const [channels, roles] = await Promise.all([
    channelIds.length ? listTextChannels(ctx.guild.id).catch(() => null) : [],
    roleId ? listNotifiableRoles(ctx.guild.id).catch(() => null) : [],
  ]);
  if (!channels || !channelIds.every((c) => channels.some((x) => x.id === c)))
    return reply(form, ctx.guild.id, { error: "Pick channels from this server." });
  if (!roles || (roleId && !roles.some((r) => r.id === roleId)))
    return reply(form, ctx.guild.id, { error: "Pick a role from this server." });
  return reply(
    form,
    ctx.guild.id,
    await save(ctx, upsertTemplate(ctx.templates, t), `Saved ${String(t.name).trim()}.`),
  );
}

export async function removeTemplate(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const id = String(form.get("templateId") ?? "");
  const gone = ctx.templates.find((t) => t.id === id);
  if (!gone) return reply(form, ctx.guild.id, { error: "That template was already removed." });
  return reply(
    form,
    ctx.guild.id,
    await save(
      ctx,
      ctx.templates.filter((t) => t.id !== id),
      `Removed ${gone.name}.`,
    ),
  );
}
