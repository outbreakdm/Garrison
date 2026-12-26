"use server";

import {
  applySettingsChange,
  checkWelcome,
  entitlements,
  getGuildPlan,
  getWelcome,
  type WelcomeConfig,
} from "@garrison/db";
import { redirect } from "next/navigation";
import type { AutoResult } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { isDangerousRole } from "@/lib/permissions";
import { checkGuildAccess } from "@/lib/session";

/**
 * Save Welcome: the settings that changed, as one JSON object, so both flows are one change with
 * one undo. Re-checks access for the server in the form, re-reads the plan, and checks channels
 * and roles belong to this server (and that roles given on join have no moderation or admin
 * powers). Unknown keys are ignored by checkWelcome.
 */
export async function saveWelcome(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "herald");
  if (!access) redirect("/servers");
  const guildId = access.guild.id;
  const back = (outcome: Outcome) => answer(form, `/servers/${guildId}/herald`, outcome);

  let patch: Partial<Record<keyof WelcomeConfig, unknown>>;
  try {
    const raw: unknown = JSON.parse(String(form.get("welcome") ?? ""));
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("not an object");
    patch = raw;
  } catch {
    return back({ error: "That form wasn't valid. Refresh and try again." });
  }

  const asked = [patch.joinChannelId, patch.leaveChannelId].filter(Boolean);
  if (asked.length) {
    const channels = await listTextChannels(guildId).catch(() => []);
    if (!asked.every((id) => channels.some((c) => c.id === id)))
      return back({ error: "Pick a text channel from this server." });
  }
  if (Array.isArray(patch.joinRoleIds) && patch.joinRoleIds.length) {
    const roles = await listGuildRoles(guildId).catch(() => null);
    if (!roles) return back({ error: "Discord didn't answer. Try again." });
    const safe = new Set<unknown>(
      roles.filter((r) => !r.managed && !isDangerousRole(r.permissions)).map((r) => r.id),
    );
    if (!patch.joinRoleIds.every((id) => safe.has(id)))
      return back({
        error:
          "Pick roles from this server's list. Roles with moderation or admin powers can't be given on join.",
      });
  }

  const db = await getDb();
  const [before, plan] = await Promise.all([getWelcome(db, guildId), getGuildPlan(db, guildId)]);
  const checked = checkWelcome(patch, entitlements(plan), before);
  if (!checked.ok) return back({ error: checked.error });
  const result = await applySettingsChange(db, {
    guildId,
    module: "welcome",
    patch: checked.value,
    userId: access.session.userId,
    username: access.session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({ ok: "Saved Welcome.", changeId: result.change.id });
}
