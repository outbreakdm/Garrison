"use server";

import { randomInt } from "node:crypto";
import {
  applySettingsChange,
  checkWorkflows,
  entitlements,
  getGuildPlan,
  getWorkflows,
  newId,
  parseWorkflow,
  readWorkflows,
  type Workflow,
  workflowTargets,
} from "@garrison/db";
import { redirect } from "next/navigation";
import type { AutoResult } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { isDangerousRole } from "@/lib/permissions";
import { checkGuildAccess } from "@/lib/session";

/**
 * Workflows (packages/db workflows.ts). The popup sends one workflow as JSON. Each save re-checks
 * access, re-reads the plan, keeps channels and roles to this server's (never giving or taking a
 * role with staff powers), and goes through Settings history. The bot checks roles again when it
 * runs one.
 */

async function load(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "workflows");
  if (!access) redirect("/servers");
  const db = await getDb();
  const [raw, plan] = await Promise.all([
    getWorkflows(db, access.guild.id),
    getGuildPlan(db, access.guild.id),
  ]);
  return { ...access, db, ent: entitlements(plan), list: readWorkflows(raw) };
}
type Loaded = Awaited<ReturnType<typeof load>>;

const back = (form: FormData, guildId: string, outcome: Outcome) =>
  answer(form, `/servers/${guildId}/workflows`, outcome);

async function save(form: FormData, ctx: Loaded, next: Workflow[], ok: string) {
  const checked = checkWorkflows(next, ctx.ent, ctx.list);
  if (!checked.ok) return back(form, ctx.guild.id, { error: checked.error });
  const result = await applySettingsChange(ctx.db, {
    guildId: ctx.guild.id,
    module: "workflows",
    patch: { workflows: checked.value },
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return back(
      form,
      ctx.guild.id,
      result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." },
    );
  return back(form, ctx.guild.id, { ok, changeId: result.change.id });
}

/** Why its channels and roles won't do, or null. */
async function targetProblem(guildId: string, w: Workflow): Promise<string | null> {
  const t = workflowTargets(w);
  const [channels, roles] = await Promise.all([
    listTextChannels(guildId).catch(() => null),
    listGuildRoles(guildId).catch(() => null),
  ]);
  if (!channels || !roles) return "Discord didn't answer. Try again.";
  if (!t.channels.every((id) => channels.some((c) => c.id === id)))
    return "Pick channels from this server's list.";
  if (![...t.gives, ...t.names].every((id) => roles.some((r) => r.id === id)))
    return "Pick roles from this server's list.";
  const unsafe = roles.find(
    (r) => t.gives.includes(r.id) && (r.managed || isDangerousRole(r.permissions)),
  );
  return unsafe
    ? `@${unsafe.name} has moderation or admin powers, or belongs to a bot, so a workflow can't give or take it.`
    : null;
}

/** Add a workflow, or save changes to one (`id`). */
export async function saveWorkflow(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  let sent: Record<string, unknown> = {};
  try {
    const parsed: unknown = JSON.parse(String(form.get("workflow") ?? ""));
    if (parsed && typeof parsed === "object") sent = parsed as Record<string, unknown>;
  } catch {
    return back(form, ctx.guild.id, { error: "That didn't come through. Refresh and try again." });
  }
  const id = String(form.get("id") ?? "");
  const was = ctx.list.find((w) => w.id === id);
  if (id && !was)
    return back(form, ctx.guild.id, { error: "That one was removed. Refresh and try again." });
  const one = parseWorkflow({
    ...sent,
    id: was?.id ?? newId(() => randomInt(0, 1_000_000) / 1_000_000),
  });
  if (!one.ok) return back(form, ctx.guild.id, { error: one.error });
  const problem = await targetProblem(ctx.guild.id, one.value);
  if (problem) return back(form, ctx.guild.id, { error: problem });
  return save(
    form,
    ctx,
    was ? ctx.list.map((w) => (w.id === was.id ? one.value : w)) : [...ctx.list, one.value],
    was ? `Saved ${one.value.name}.` : `Added ${one.value.name}. It runs from now on.`,
  );
}

export async function removeWorkflow(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const gone = ctx.list.find((w) => w.id === String(form.get("id") ?? ""));
  if (!gone) return back(form, ctx.guild.id, { error: "That workflow was already removed." });
  return save(
    form,
    ctx,
    ctx.list.filter((w) => w.id !== gone.id),
    `Deleted ${gone.name}.`,
  );
}
