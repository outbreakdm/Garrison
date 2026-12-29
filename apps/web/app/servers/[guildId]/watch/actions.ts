"use server";

import {
  addMemberNote,
  applySettingsChange,
  checkAutomod,
  checkReportSettings,
  closeReport,
  type DashboardRole,
  decideAppeal,
  entitlements,
  getAppeal,
  getAutomod,
  getCase,
  getGuildPlan,
  getReportSettings,
  NOTE_MAX,
  queueDashboardAction,
  removeMemberNote,
} from "@garrison/db";
import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { type AutoResult, isAuto, ownedFields } from "@/lib/autosave";
import { wakeBot } from "@/lib/bot";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { flashBack } from "@/lib/flash";
import { answer, type Outcome } from "@/lib/outcome";
import { checkGuildAccess } from "@/lib/session";

/**
 * Notes and appeals on the dashboard. Each re-checks access for the server in the
 * form; everything is scoped to that server's ID.
 */

async function access(form: FormData, need: DashboardRole = "editor") {
  const a = await checkGuildAccess(
    String(form.get("guildId") ?? ""),
    need,
    need === "manager" ? undefined : "watch",
  );
  if (!a) redirect("/servers");
  return a;
}

export async function addNote(form: FormData) {
  const { guild, session } = await access(form);
  const userId = String(form.get("userId") ?? "");
  const path = `/servers/${guild.id}/watch/member/${userId}`;
  if (!/^\d{17,20}$/.test(userId)) redirect(`/servers/${guild.id}/watch`);
  const body = String(form.get("body") ?? "").trim();
  if (!body) return flashBack(path, { error: "Write the note first." }, "#notes");
  if (body.length > NOTE_MAX)
    return flashBack(path, { error: `Notes can be ${NOTE_MAX} characters.` }, "#notes");
  await addMemberNote(await getDb(), {
    guildId: guild.id,
    userId,
    authorId: session.userId,
    authorName: session.username,
    body,
  });
  return flashBack(path, { ok: "Note added. Only staff see it." }, "#notes");
}

export async function removeNote(form: FormData) {
  const { guild, session } = await access(form);
  const userId = String(form.get("userId") ?? "");
  const id = Number(form.get("noteId"));
  const path = `/servers/${guild.id}/watch/member/${userId}`;
  if (!/^\d{17,20}$/.test(userId) || !Number.isInteger(id)) redirect(`/servers/${guild.id}/watch`);
  const ok = await removeMemberNote(await getDb(), guild.id, id, session.userId);
  return flashBack(
    path,
    ok ? { ok: "Note removed." } : { error: "That note was already removed." },
    "#notes",
  );
}

/** Accept or deny an appeal, with a reply the member sees on the appeal page. */
export async function decide(form: FormData) {
  // Accepting can undo a case through the bot: a manager's call.
  const { guild, session } = await access(form, "manager");
  const back = (o: { ok: string } | { error: string }) =>
    flashBack(`/servers/${guild.id}/watch`, o, "#appeals");
  const id = String(form.get("appealId") ?? "");
  const status = form.get("decision") === "accept" ? "accepted" : "denied";
  const response =
    String(form.get("response") ?? "")
      .trim()
      .slice(0, 1000) || null;
  const db = await getDb();
  const appeal = /^[0-9a-f-]{36}$/.test(id) ? await getAppeal(db, guild.id, id) : null;
  if (!appeal) return back({ error: "That appeal was removed." });
  const done = await decideAppeal(db, {
    guildId: guild.id,
    id,
    status,
    response,
    reviewer: { id: session.userId, name: session.username },
  });
  if (!done) return back({ error: "Someone already decided that appeal." });
  // Accepting can also undo the case it was about (a request Garrison checks again).
  let undo = "";
  if (status === "accepted" && form.get("undo") === "on" && appeal.caseNumber) {
    const c = await getCase(db, guild.id, appeal.caseNumber);
    if (c && !c.revokedAt) {
      const queued = await queueDashboardAction(
        db,
        guild.id,
        { id: session.userId, name: session.username },
        { kind: "undo_case", payload: { caseNumber: c.caseNumber } },
      );
      wakeBot();
      undo = queued.ok
        ? ` Case #${c.caseNumber} is being undone.`
        : " Undo the case from Requests.";
    }
  }
  return back({
    ok: `${status === "accepted" ? "Accepted" : "Denied"} ${appeal.username}'s appeal. They see it on the appeal page.${undo}`,
  });
}

/**
 * Automod rules. Roles and channels must be this server's; the plan is checked like the bot
 * does. The Moderation page splits automod over several panels that save themselves, each
 * sending only its own fields (`_fields`); every other field keeps its stored value.
 */
export async function saveAutomod(form: FormData): Promise<AutoResult> {
  const { guild, session } = await access(form);
  const auto = isAuto(form);
  const back = (
    o: { ok: string; changeId?: string } | { error: string } | "unchanged",
  ): Promise<AutoResult> | AutoResult => {
    if (auto) {
      if (o === "unchanged") return { status: "unchanged" };
      if ("error" in o) return { status: "error", message: o.error };
      refresh();
      return { status: "saved", message: o.ok, changeId: o.changeId ?? null };
    }
    return flashBack(
      `/servers/${guild.id}/watch`,
      o === "unchanged" ? { error: "Nothing changed." } : "error" in o ? o : { ok: o.ok },
      "#automod",
    );
  };
  const db = await getDb();
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const [before, plan, roles, channels] = await Promise.all([
    getAutomod(db, guild.id),
    getGuildPlan(db, guild.id),
    take("exemptRoleIds") ? listGuildRoles(guild.id).catch(() => null) : [],
    take("exemptChannelIds") ? listTextChannels(guild.id).catch(() => null) : [],
  ]);
  if (!roles || !channels) return back({ error: "Discord didn't answer. Try again." });
  const on = (k: keyof typeof before) => (take(k) ? form.get(k) === "on" : before[k]);
  const num = (k: keyof typeof before) => (take(k) ? Number(form.get(k)) : before[k]);
  const all = (k: keyof typeof before) => (take(k) ? form.getAll(k).map(String) : before[k]);
  const raw = {
    enabled: on("enabled"),
    scamLinks: on("scamLinks"),
    invites: on("invites"),
    mentionLimit: num("mentionLimit"),
    spamCount: num("spamCount"),
    spamSeconds: num("spamSeconds"),
    // One box per word; an older one-per-line value still splits the same way.
    words: all("words"),
    action: take("action") ? String(form.get("action") ?? "") : before.action,
    timeoutMinutes: num("timeoutMinutes"),
    exemptRoleIds: all("exemptRoleIds") as string[],
    exemptChannelIds: all("exemptChannelIds") as string[],
    aiEnabled: on("aiEnabled"),
    aiCategories: all("aiCategories"),
    aiStrictness: take("aiStrictness")
      ? String(form.get("aiStrictness") ?? "medium")
      : before.aiStrictness,
    regexPatterns: all("regexPatterns"),
    regexAllow: all("regexAllow"),
  };
  const roleIds = new Set(roles.map((r) => r.id));
  const channelIds = new Set(channels.map((c) => c.id));
  if (
    (take("exemptRoleIds") && !raw.exemptRoleIds.every((id) => roleIds.has(id))) ||
    (take("exemptChannelIds") && !raw.exemptChannelIds.every((id) => channelIds.has(id)))
  )
    return back({ error: "Pick roles and channels from this server's lists." });
  const checked = checkAutomod(raw, entitlements(plan), before);
  if (!checked.ok) return back({ error: checked.error });
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "automod",
    patch: { ...checked.value },
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return result.reason === "unchanged"
      ? back("unchanged")
      : back({ error: "Try again in a minute." });
  const ok = own?.has("words")
    ? "Saved the blocked words."
    : own?.has("regexPatterns")
      ? checked.value.enabled
        ? "Saved the patterns. Discord blocks with them within a minute."
        : "Saved the patterns. They start blocking when Automod is on."
      : own?.has("aiEnabled")
        ? "Saved AI moderation."
        : own?.has("exemptRoleIds")
          ? "Saved who automod skips."
          : checked.value.enabled
            ? "Saved. Automod is on."
            : "Saved. Automod is off.";
  return back({ ok, changeId: result.change.id });
}

/** Where reports go, and which staff role is pinged. */
export async function saveReports(form: FormData): Promise<AutoResult> {
  const access = await checkGuildAccess(String(form.get("guildId") ?? ""), "editor", "watch");
  if (!access) redirect("/servers");
  const { guild, session } = access;
  const back = (outcome: Outcome) =>
    answer(form, `/servers/${guild.id}/watch?tab=reports`, outcome);
  const db = await getDb();
  const before = await getReportSettings(db, guild.id);
  const own = ownedFields(form);
  const take = (k: string) => !own || own.has(k);
  const checked = checkReportSettings({
    enabled: take("enabled") ? form.get("enabled") === "on" : before.enabled,
    channelId: take("channelId") ? String(form.get("channelId") ?? "") || null : before.channelId,
    staffRoleId: take("staffRoleId")
      ? String(form.get("staffRoleId") ?? "") || null
      : before.staffRoleId,
  });
  if (!checked.ok) return back({ error: checked.error });
  if (checked.value.channelId) {
    const channels = await listTextChannels(guild.id).catch(() => null);
    if (!channels) return back({ error: "Discord didn't answer. Try again." });
    if (!channels.some((c) => c.id === checked.value.channelId))
      return back({ error: "Pick a text channel from this server." });
  }
  if (checked.value.staffRoleId) {
    const roles = await listGuildRoles(guild.id).catch(() => null);
    if (!roles) return back({ error: "Discord didn't answer. Try again." });
    if (!roles.some((r) => r.id === checked.value.staffRoleId))
      return back({ error: "Pick a role from this server's list." });
  }
  const result = await applySettingsChange(db, {
    guildId: guild.id,
    module: "reports",
    patch: checked.value,
    userId: session.userId,
    username: session.username,
  });
  if (!result.ok)
    return result.reason === "unchanged"
      ? back("unchanged")
      : back({ error: "Try again in a minute." });
  return back({
    ok: checked.value.enabled ? "Saved. Reports are on." : "Saved. Reports are off.",
    changeId: result.change.id,
  });
}

/** Dismiss an open report from the dashboard. Discord's card is left for staff to clear. */
export async function dismissReport(form: FormData) {
  const { guild, session } = await access(form);
  const id = String(form.get("reportId") ?? "");
  const path = `/servers/${guild.id}/watch?tab=reports`;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return flashBack(path, { error: "That report is gone." });
  const closed = await closeReport(await getDb(), guild.id, id, {
    status: "dismissed",
    handledBy: session.userId,
  });
  return flashBack(
    path,
    closed ? { ok: "Report dismissed." } : { error: "That report was already handled." },
  );
}
