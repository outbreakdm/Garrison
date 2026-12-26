"use server";

import { applySettingsChange, checkStreamRequests, getStreamRequests } from "@garrison/db";
import { redirect } from "next/navigation";
import { type AutoResult, ownedFields } from "@/lib/autosave";
import { getDb } from "@/lib/db";
import { listNotifiableRoles, listTextChannels } from "@/lib/discord";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Members asking for their stream: on or off, the staff channel, where approved streams
 * announce and who they ping, and the request panel's words. The switch and each
 * popup send only their own fields (`_fields`). Channels and the role must be this server's;
 * posting the panel and deciding are requests to the bot.
 */
export async function saveStreamRequests(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "beacon");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) => answer(form, `/servers/${guild.id}/beacon`, outcome);
  const db = await getDb();
  const before = await getStreamRequests(db, guild.id);
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const id = (k: "requestReviewChannelId" | "requestAlertChannelId" | "requestRoleId") =>
    take(k) ? String(form.get(k) ?? "") || null : before[k];
  const words = (k: "requestPanelTitle" | "requestPanelBody") =>
    take(k) ? String(form.get(k) ?? "") : before[k];
  const raw = {
    requestsEnabled: take("requestsEnabled")
      ? form.get("requestsEnabled") === "on"
      : before.requestsEnabled,
    requestReviewChannelId: id("requestReviewChannelId"),
    requestAlertChannelId: id("requestAlertChannelId"),
    requestRoleId: id("requestRoleId"),
    requestPanelTitle: words("requestPanelTitle"),
    requestPanelBody: words("requestPanelBody"),
  };
  const [channels, roles] = await Promise.all([
    listTextChannels(guild.id).catch(() => null),
    listNotifiableRoles(guild.id).catch(() => null),
  ]);
  if (!channels || !roles) return back({ error: "Discord didn't answer. Try again." });
  for (const k of ["requestReviewChannelId", "requestAlertChannelId"] as const)
    if (take(k) && raw[k] && !channels.some((c) => c.id === raw[k]))
      return back({ error: "Pick text channels from this server's list." });
  if (take("requestRoleId") && raw.requestRoleId && !roles.some((r) => r.id === raw.requestRoleId))
    return back({ error: "Pick the role to ping from this server's list." });
  const checked = checkStreamRequests(raw);
  if (!checked.ok) return back({ error: checked.error });
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "alerts",
    patch: { ...checked.value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return back(result.reason === "unchanged" ? "unchanged" : { error: "Try again in a minute." });
  return back({
    ok: take("requestsEnabled")
      ? checked.value.requestsEnabled
        ? before.requestPanelMessageId
          ? "On. Members can ask from the panel."
          : "On. Post the request panel next."
        : "Off. Members can't ask; requests already waiting stay."
      : take("requestPanelTitle") && before.requestPanelMessageId
        ? "Saved. Post the panel again to update the one in Discord."
        : "Saved.",
    changeId: result.change.id,
  });
}
