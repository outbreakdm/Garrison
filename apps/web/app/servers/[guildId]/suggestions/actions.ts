"use server";

import {
  applySettingsChange,
  checkSuggestionPanel,
  checkSuggestions,
  entitlements,
  getGuildPlan,
  getSuggestionSettings,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Suggestions settings, from the page's switches or the channel popup: each sends only its own
 * fields (`_fields`). Re-checks access, the plan, and that the channel is in this server.
 */
export async function saveSuggestions(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "suggestions");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) => answer(form, `/servers/${guild.id}/suggestions`, outcome);
  const db = await getDb();
  const [before, plan, channels] = await Promise.all([
    getSuggestionSettings(db, guild.id),
    getGuildPlan(db, guild.id),
    listTextChannels(guild.id).catch(() => null),
  ]);
  if (!channels) return back({ error: "Discord didn't answer. Try again." });
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const raw = {
    enabled: take("enabled") ? form.get("enabled") === "on" : before.enabled,
    channelId: take("channelId") ? String(form.get("channelId") ?? "") || null : before.channelId,
    anonymous: take("anonymous") ? form.get("anonymous") === "on" : before.anonymous,
  };
  if (take("channelId") && raw.channelId && !channels.some((c) => c.id === raw.channelId))
    return back({ error: "Pick a text channel from this server's list." });
  const checked = checkSuggestions(raw, entitlements(plan), before);
  if (!checked.ok) return back({ error: checked.error });
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "suggestions",
    patch: { ...checked.value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({
    ok: checked.value.enabled
      ? "Saved. Post the panel, or members can use /suggest."
      : "Saved. Suggestions are off; cards already posted keep their votes.",
    changeId: result.change.id,
  });
}

/**
 * The suggestions panel and its form. Text left as the standard is stored as none; posting it
 * is a request to the bot (post_suggestion_panel), which uses what's saved here.
 */
export async function saveSuggestionPanel(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "suggestions");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) => answer(form, `/servers/${guild.id}/suggestions`, outcome);
  let questions: unknown = [];
  try {
    questions = JSON.parse(String(form.get("questions") ?? "[]"));
  } catch {
    return back({ error: "Refresh the page and try again." });
  }
  const checked = checkSuggestionPanel({
    panelTitle: String(form.get("panelTitle") ?? ""),
    panelBody: String(form.get("panelBody") ?? ""),
    buttonLabel: String(form.get("buttonLabel") ?? ""),
    questions,
    panelSticky: form.get("panelSticky") === "on",
  });
  if (!checked.ok) return back({ error: checked.error });
  const db = await getDb();
  const before = await getSuggestionSettings(db, guild.id);
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "suggestions",
    patch: { ...checked.value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({
    ok: before.panelMessageId
      ? "Saved the panel. Post it again to update the one in Discord."
      : "Saved the panel. Post it when it's ready.",
    changeId: result.change.id,
  });
}
