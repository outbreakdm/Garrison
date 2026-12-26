"use server";

import { applySettingsChange, getFunSettings } from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { isDangerousRole } from "@/lib/permissions";
import { checkGuildAccess } from "@/lib/session";

/**
 * Fun extras (packages/db fun.ts): birthdays and counting. Each switch and popup sends only its
 * own fields (`_fields`); the rest keep their stored values. Re-checks access, keeps channels and
 * the role to this server's (never a role with moderation powers), and saves with history.
 */
export async function saveFun(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "fun");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) => answer(form, `/servers/${guild.id}/fun`, outcome);
  const db = await getDb();
  const before = await getFunSettings(db, guild.id);
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const on = (k: "birthdaysEnabled" | "countingEnabled") =>
    take(k) ? form.get(k) === "on" : before[k];
  const id = (k: "birthdayChannelId" | "birthdayRoleId" | "countingChannelId") =>
    take(k) ? String(form.get(k) ?? "") || null : before[k];
  const patch = {
    birthdaysEnabled: on("birthdaysEnabled"),
    birthdayChannelId: id("birthdayChannelId"),
    birthdayRoleId: id("birthdayRoleId"),
    countingEnabled: on("countingEnabled"),
    countingChannelId: id("countingChannelId"),
  };
  if (patch.birthdaysEnabled && !patch.birthdayChannelId)
    return back({ error: "Pick the channel birthday greetings go to." });
  if (patch.countingEnabled && !patch.countingChannelId)
    return back({ error: "Pick the counting channel." });
  const [channels, roles] = await Promise.all([
    listTextChannels(guild.id).catch(() => null),
    patch.birthdayRoleId ? listGuildRoles(guild.id).catch(() => null) : [],
  ]);
  if (!channels || !roles) return back({ error: "Discord didn't answer. Try again." });
  // Only what this form changes: a channel deleted since mustn't block another switch.
  for (const k of ["birthdayChannelId", "countingChannelId"] as const)
    if (take(k) && patch[k] && !channels.some((c) => c.id === patch[k]))
      return back({ error: "Pick channels from this server's list." });
  if (take("birthdayRoleId") && patch.birthdayRoleId) {
    const role = roles.find((r) => r.id === patch.birthdayRoleId);
    if (!role) return back({ error: "Pick the birthday role from this server's list." });
    if (role.managed || isDangerousRole(role.permissions))
      return back({
        error: `@${role.name} has moderation or admin powers, or belongs to a bot, so it can't be the birthday role.`,
      });
  }
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "fun",
    patch,
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({ ok: "Saved.", changeId: result.change.id });
}
