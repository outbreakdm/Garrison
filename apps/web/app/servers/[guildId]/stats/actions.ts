"use server";

import {
  applySettingsChange,
  checkServerStats,
  entitlements,
  getGuildPlan,
  getServerStats,
  newStatKey,
  type ServerStatsConfig,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { getServerLayout } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Server stats: the switch and the category, and each counter from its own popup. Every save
 * re-checks access and the plan, changes only what it was sent, and checks the whole list the
 * way the bot reads it.
 */

async function load(form: FormData) {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "stats");
  if (!access) redirect("/servers");
  const db = await getDb();
  const [before, plan] = await Promise.all([
    getServerStats(db, access.guild.id),
    getGuildPlan(db, access.guild.id),
  ]);
  return { ...access, db, before, ent: entitlements(plan) };
}

type Ctx = Awaited<ReturnType<typeof load>>;

const back = (form: FormData, guildId: string, outcome: Outcome) =>
  answer(form, `/servers/${guildId}/stats`, outcome);

async function save(
  form: FormData,
  ctx: Ctx,
  next: Record<keyof ServerStatsConfig, unknown>,
  ok: (value: ServerStatsConfig) => string,
): Promise<AutoResult> {
  const checked = checkServerStats(next, ctx.ent, ctx.before);
  if (!checked.ok) return back(form, ctx.guild.id, { error: checked.error });
  const result = await applySettingsChange(ctx.db, {
    guildId: ctx.guild.id,
    module: "stats",
    patch: { ...checked.value },
    userId: ctx.session.userId,
    username: ctx.session.username,
  });
  if (!result.ok)
    return back(
      form,
      ctx.guild.id,
      result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." },
    );
  return back(form, ctx.guild.id, { ok: ok(checked.value), changeId: result.change.id });
}

/** On or off, and the category Garrison's channels go in. */
export async function saveServerStats(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const categoryId = take("categoryId")
    ? String(form.get("categoryId") ?? "") || null
    : ctx.before.categoryId;
  if (take("categoryId") && categoryId) {
    const layout = await getServerLayout(ctx.guild.id).catch(() => null);
    if (!layout) return back(form, ctx.guild.id, { error: "Discord didn't answer. Try again." });
    if (!layout.categories.some((c) => c.id === categoryId))
      return back(form, ctx.guild.id, { error: "Pick a category from this server's list." });
  }
  const next = {
    ...ctx.before,
    categoryId,
    enabled: take("enabled") ? form.get("enabled") === "on" : ctx.before.enabled,
  };
  return save(form, ctx, next, (v) =>
    !take("enabled")
      ? "Saved."
      : v.enabled
        ? "On. Garrison makes the channels within a minute."
        : "Off. Garrison removes the channels it made within a minute.",
  );
}

/** Add a counter, or save one (`key`). */
export async function saveCounter(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const key = String(form.get("key") ?? "");
  const was = ctx.before.counters.find((c) => c.key === key);
  if (key && !was)
    return back(form, ctx.guild.id, { error: "That counter was removed. Refresh and try again." });
  const layout = await getServerLayout(ctx.guild.id).catch(() => null);
  if (!layout) return back(form, ctx.guild.id, { error: "Discord didn't answer. Try again." });
  // What it counts is fixed once added: another count is another counter.
  const kind = was?.kind ?? String(form.get("kind") ?? "");
  const roleId = kind === "role" ? String(form.get("roleId") ?? "") || null : null;
  const channelId = String(form.get("channelId") ?? "") || null;
  if (!was && kind !== "role" && ctx.before.counters.some((c) => c.kind === kind))
    return back(form, ctx.guild.id, { error: "That's already counted." });
  if (roleId && !layout.roles.some((r) => r.id === roleId))
    return back(form, ctx.guild.id, { error: "Pick a role from this server's list." });
  const voice = [...layout.loose, ...layout.categories.flatMap((c) => c.channels)].filter(
    (c) => c.kind === "voice",
  );
  if (channelId && !voice.some((c) => c.id === channelId))
    return back(form, ctx.guild.id, { error: "Pick a voice channel from this server's list." });
  const next = {
    key: was?.key ?? newStatKey(),
    kind,
    roleId,
    template: String(form.get("template") ?? ""),
    channelId,
  };
  const counters = was
    ? ctx.before.counters.map((c) => (c.key === key ? next : c))
    : [...ctx.before.counters, next];
  return save(form, ctx, { ...ctx.before, counters }, (v) =>
    v.enabled
      ? "Saved. The channel updates within ten minutes."
      : "Saved. Turn server stats on to show it.",
  );
}

/** Remove a counter. The last one takes server stats off with it: there'd be nothing to show. */
export async function removeCounter(form: FormData): Promise<AutoResult> {
  const ctx = await load(form);
  const key = String(form.get("key") ?? "");
  const counters = ctx.before.counters.filter((c) => c.key !== key);
  if (counters.length === ctx.before.counters.length)
    return back(form, ctx.guild.id, { error: "That counter was already removed." });
  const enabled = ctx.before.enabled && counters.length > 0;
  return save(form, ctx, { ...ctx.before, counters, enabled }, () =>
    ctx.before.enabled && !enabled
      ? "Removed. With no counters left, server stats are off."
      : "Removed the counter.",
  );
}
