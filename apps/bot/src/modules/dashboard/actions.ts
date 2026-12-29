import {
  BULK_MAX,
  claimDashboardActions,
  closeLfg,
  countScheduledOps,
  createOpsEvent,
  type DashboardAction,
  finishDashboardAction,
  getDashboardAccess,
  getGatehouseSettings,
  getLfgPost,
  getOpsEvent,
  getOpsTimezone,
  getQmBuildByVersion,
  getRoleMenuPost,
  getRosterTeam,
  isStaff,
  listSignups,
  MANAGER_REQUEST_KINDS,
  mayRequest,
  newRefCode,
  pausedText,
  recordRoleMenuPost,
  resolveAccess,
  saveHealthSnapshot,
  setOpsMessage,
  signUp,
  updateGatehouseSettings,
} from "@garrison/db";
import { type Client, type Guild, type GuildMember, PermissionFlagsBits } from "discord.js";
import { z } from "zod";
import type { BotContext } from "../../commands/types.js";
import { cardMessage } from "../../lib/card.js";
import { safeText } from "../../lib/text.js";
import { doPostStreamPanel, doStreamRequestDecide } from "../alerts/requests.js";
import { doTestAlert } from "../alerts/service.js";
import { doApplicationDecide, doPostApplicationPanel } from "../applications/service.js";
import { postMessageNow } from "../dispatch/service.js";
import { doPostShopPanel } from "../economy/panel.js";
import { buy, decidePurchase, staffAdjust } from "../economy/service.js";
import { restoreQuarantine } from "../gatehouse/anti-nuke.js";
import { doBackupCreate, doBackupRestore } from "../gatehouse/backup.js";
import { verifyPanel } from "../gatehouse/embeds.js";
import { decideAnswers, questionsOf, receiveAnswers } from "../gatehouse/questions.js";
import {
  invalidateGatehouseSettings,
  lockGuild,
  unlockGuild,
  verifyMember,
} from "../gatehouse/service.js";
import { doGiveawayAction, doStartGiveaway } from "../giveaways/service.js";
import { healthFor } from "../health/command.js";
import { shortages } from "../ops/card.js";
import { MAX_SCHEDULED } from "../ops/commands.js";
import {
  announcePromotion,
  cancelRaidOccurrence,
  raidCard,
  refreshOpsCard,
} from "../ops/service.js";
import { parseWhen } from "../ops/when.js";
import { applyBotProfile } from "../profile/apply.js";
import { undoBuild, undoSettingsNote } from "../quartermaster/service.js";
import { doTemplateApply, doTemplateSave } from "../quartermaster/templates.js";
import { doPostLfgPanel } from "../rally/panel.js";
import { parseSlots } from "../rally/parse.js";
import { refreshCard } from "../rally/service.js";
import { doRanksImport, doRanksImportUndo } from "../ranks/import.js";
import { doSeasonStart } from "../ranks/seasons.js";
import { menuRoleProblem, menuRoleProblemText, roleMenuMessage } from "../roles/menu.js";
import { loadMenu, roleFacts } from "../roles/service.js";
import { doPostSuggestionPanel, doSuggestionStatus } from "../suggestions/service.js";
import { doPostTicketPanel, doTicketAction, doTicketReply } from "../tickets/dashboard.js";
import {
  doScrimCancel,
  doTournamentCancel,
  doTournamentConfirm,
  doTournamentCreate,
  doTournamentStart,
} from "../tournaments/dashboard.js";
import { undoCase } from "../watch/service.js";
import {
  doCreateLfg,
  doLfgJoin,
  doLfgLeave,
  doModAction,
  doPostLineup,
  doPurge,
  doQmApply,
  doQmCancel,
  doQmChat,
  doQmEdit,
  doQmPlan,
  doQmRemove,
  doRaidAnswer,
  doRaidSignup,
  doRaidWithdraw,
} from "./more.js";

/**
 * Works through requests the dashboard queued. Nothing from the row is
 * trusted: the payload is parsed again here, the requester must still have
 * Administrator (or access a manager shared), and every Discord object must belong to the request's server.
 * Outcomes are short messages written here, never raw errors.
 */

type Outcome = { ok: boolean; message: string };
const fail = (message: string): Outcome => ({ ok: false, message });

const snowflake = z.string().regex(/^\d{17,20}$/);
const uuid = z.string().uuid();
const webAnswers = z.object({
  answers: z.record(z.string().max(20), z.string().max(1000)).optional(),
});
const verifyDecision = z.object({ id: uuid, approve: z.boolean() });
const economyAdjust = z.object({
  userId: snowflake,
  amount: z
    .number()
    .int()
    .refine((n) => n !== 0 && Math.abs(n) <= 1_000_000),
  reason: z.string().trim().min(1).max(200),
});
const economyBuy = z.object({
  itemId: z.string().regex(/^[a-z0-9]{6,16}$/),
  answer: z.string().max(300).optional(),
});
const economyPurchase = z.object({ id: uuid, done: z.boolean() });
const createRaid = z.object({
  channelId: snowflake,
  title: z.string().trim().min(1).max(80),
  when: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/),
  roles: z.string().trim().min(1).max(120),
  note: z.string().trim().max(200).nullable(),
  repeatWeekly: z.boolean(),
  style: z.enum(["simple", "organized"]).optional(),
  teamId: uuid.nullable().optional(),
});
const moveSignup = z.object({ eventId: uuid, userId: snowflake, role: z.string().min(1).max(40) });
const callSignups = z.object({ eventId: uuid });
const idOnly = z.object({ id: uuid });
const lockdownStart = z.object({
  durationMinutes: z.number().int().min(1).max(1440).nullable(),
  pauseInvites: z.boolean(),
  reason: z.string().trim().max(200).nullable(),
});
const caseNumber = z.object({ caseNumber: z.number().int().min(1) });
const caseNumbers = z.object({
  caseNumbers: z.array(z.number().int().min(1)).min(1).max(BULK_MAX),
});
const ticketBulk = z.object({
  op: z.enum(["claim", "close"]),
  ticketIds: z.array(uuid).min(1).max(BULK_MAX),
  reason: z.string().max(500).nullable(),
});

/**
 * Several of the same action from one dashboard request: each done in turn, with the same
 * checks as if it were asked alone, and one line saying what happened to all of them.
 */
async function each(
  items: string[],
  run: (item: string) => Promise<Outcome>,
  done: (n: number) => string,
  label: (item: string) => string = () => "",
) {
  const failed: string[] = [];
  for (const item of items) {
    const r: Outcome = await run(item).catch((error: unknown) =>
      fail(error instanceof Error ? error.message : "It failed."),
    );
    if (!r.ok) failed.push(`${label(item)}${r.message}`);
  }
  const worked = items.length - failed.length;
  if (!worked) return fail(`None of them went through. ${failed.slice(0, 3).join(" ")}`);
  return {
    ok: true,
    message: failed.length
      ? `${done(worked)} ${failed.length} didn't: ${failed.slice(0, 3).join(" ")}`
      : done(worked),
  };
}
const buildVersion = z.object({ version: z.number().int().min(1) });
const verifyPanelPayload = z.object({ channelId: snowflake });
const postRoleMenu = z.object({
  menuId: z.string().regex(/^[a-z0-9]{6,16}$/),
  channelId: snowflake,
});
const antiNuke = z.object({
  enabled: z.boolean(),
  trustedIds: z.array(snowflake).max(10),
  deleteThreshold: z.number().int().min(2).max(50),
  banThreshold: z.number().int().min(2).max(100),
});

/** Outcomes are shown as plain text on the dashboard: turn Discord mention codes into words. */
export function plainOutcome(text: string) {
  return text
    .replace(/<@&\d+>/g, "a role")
    .replace(/<#\d+>/g, "a channel")
    .replace(/<@!?\d+>/g, "that member")
    .slice(0, 300);
}

/** Requests that only change the requester's own place in a group or raid. */
const SELF_SERVICE = new Set([
  "lfg_join",
  "lfg_leave",
  "raid_signup",
  "raid_withdraw",
  "raid_answer",
  // Buying from the shop on the member page: only the buyer's own coins.
  "economy_buy",
]);

/**
 * May this member still make this request? The owner and anyone with Administrator may make
 * any. Someone a manager gave Editor access on the dashboard (by name, or through a role
 * they have now) may make the rest, never one that acts on members or the server's
 * structure (MANAGER_REQUEST_KINDS). Re-checked here: the dashboard's word isn't enough.
 */
async function requester(
  ctx: BotContext,
  guild: Guild,
  userId: string,
  kind: string,
): Promise<GuildMember | null> {
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return null;
  if (guild.ownerId === member.id || member.permissions.has(PermissionFlagsBits.Administrator))
    return member;
  // Grants and access groups, read again: Edit on the request's area, and for a manager-only
  // request the switch a manager trusted their group with.
  const { grants, groups } = await getDashboardAccess(ctx.db, guild.id).catch(() => ({
    grants: [],
    groups: [],
  }));
  const roleIds = [...(member.roles?.cache?.keys() ?? [])];
  const access = resolveAccess(grants, groups, member.id, roleIds);
  return access && mayRequest(access, kind) ? member : null;
}

async function doCreateRaid(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = createRaid.safeParse(raw);
  if (!p.success) return fail("That raid request wasn't valid.");
  const channel = guild.channels.cache.get(p.data.channelId);
  if (!channel?.isSendable() || !channel.isTextBased())
    return fail("That channel isn't a text channel I can post in.");
  // The requester must be able to post there themselves, and so must Garrison.
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
  if (!channel.permissionsFor(member)?.has(needed))
    return fail("You can't post in that channel, so Garrison won't either.");
  const me = guild.members.me;
  if (!me || !channel.permissionsFor(me)?.has([...needed, PermissionFlagsBits.EmbedLinks]))
    return fail("Garrison can't post embeds in that channel. Check its permissions.");
  const tz = await getOpsTimezone(ctx.db, guild.id);
  const when = parseWhen(p.data.when, tz);
  if (!when.ok) return fail(when.error);
  const slots = parseSlots(p.data.roles, null);
  if (!slots.ok) return fail(slots.error);
  if ((await countScheduledOps(ctx.db, guild.id)) >= MAX_SCHEDULED)
    return fail(`This server has ${MAX_SCHEDULED} raids scheduled. Cancel one first.`);
  const team = p.data.teamId ? await getRosterTeam(ctx.db, guild.id, p.data.teamId) : null;
  if (p.data.teamId && !team) return fail("That roster team is gone.");
  const event = await createOpsEvent(ctx.db, {
    guildId: guild.id,
    channelId: channel.id,
    hostId: member.id,
    title: p.data.title,
    note: p.data.note || null,
    slots: slots.value,
    startsAt: when.value,
    timezone: tz,
    repeatWeekly: p.data.repeatWeekly,
    style: team || p.data.style === "organized" ? "organized" : "simple",
    teamId: team?.id ?? null,
  });
  if (!event) return fail("Garrison couldn't schedule that. Try again.");
  const sent = await channel.send(cardMessage(await raidCard(ctx, event, []))).catch(() => null);
  if (!sent) return fail("The raid is saved, but posting the card failed.");
  await setOpsMessage(ctx.db, event.id, sent.id);
  return { ok: true, message: `Posted ${p.data.title} in #${channel.name}.` };
}

async function doMoveSignup(ctx: BotContext, guild: Guild, raw: unknown) {
  const p = moveSignup.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const event = await getOpsEvent(ctx.db, guild.id, p.data.eventId);
  if (event?.status !== "scheduled") return fail("That raid isn't scheduled anymore.");
  const current = (await listSignups(ctx.db, event.id)).find((s) => s.userId === p.data.userId);
  if (!current?.bench) return fail("That player isn't on the bench anymore.");
  const res = await signUp(ctx.db, event.id, p.data.userId, p.data.role, current.spec, false);
  if (!res.ok)
    return fail(
      res.reason === "no_such_role" ? "That role isn't in this raid." : "Nothing changed.",
    );
  if (res.benched) return fail(`${p.data.role} is full. They stay on the bench.`);
  await refreshOpsCard(ctx, guild, res.event, res.signups);
  const moved = res.signups.find((s) => s.userId === p.data.userId);
  if (moved) await announcePromotion(guild, res.event, moved);
  return { ok: true, message: `Moved them to ${p.data.role} for ${event.title}.` };
}

async function doCallSignups(ctx: BotContext, guild: Guild, raw: unknown) {
  const p = callSignups.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const event = await getOpsEvent(ctx.db, guild.id, p.data.eventId);
  if (event?.status !== "scheduled") return fail("That raid isn't scheduled anymore.");
  const short = shortages(event, await listSignups(ctx.db, event.id));
  if (!short) return fail("Every role is filled already.");
  const channel = guild.channels.cache.get(event.channelId);
  if (!channel?.isSendable()) return fail("Garrison can't post in the raid's channel.");
  const link = event.messageId
    ? ` Sign up: https://discord.com/channels/${guild.id}/${event.channelId}/${event.messageId}`
    : "";
  const sent = await channel
    .send({
      content: `**${safeText(event.title)}** <t:${Math.floor(event.startsAt.getTime() / 1000)}:R> still needs players: ${short}.${link}`,
      // Never pings: a call for signups is a message, not a mention.
      allowedMentions: { parse: [] },
    })
    .catch(() => null);
  return sent ? { ok: true, message: `Posted a call for ${short}.` } : fail("Posting failed.");
}

async function doLockdownStart(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = lockdownStart.safeParse(raw);
  if (!p.success) return fail("That lockdown request wasn't valid.");
  const res = await lockGuild(ctx, guild, {
    source: "manual",
    reason: p.data.reason || "Locked from the dashboard",
    actorId: member.id,
    actorTag: member.user.username,
    durationMinutes: p.data.durationMinutes,
    pauseInvites: p.data.pauseInvites,
  });
  if (!res.ok) return fail(res.error);
  const lifts = p.data.durationMinutes ? ` It lifts in ${p.data.durationMinutes} min.` : "";
  return {
    ok: true,
    message: `Server locked: ${res.channels} channels${res.failed ? `, ${res.failed} couldn't be changed` : ""}.${lifts}`,
  };
}

async function doLockdownEnd(ctx: BotContext, guild: Guild, member: GuildMember) {
  const res = await unlockGuild(ctx, guild, { id: member.id, tag: member.user.username });
  if (!res.ok) return fail(res.error);
  return {
    ok: true,
    message: `Lockdown lifted: ${res.restored} channels restored${res.failed ? `, ${res.failed} couldn't be` : ""}.`,
  };
}

async function doReleaseQuarantine(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
) {
  const p = idOnly.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  // restoreQuarantine itself allows only the owner or a trusted user.
  const res = await restoreQuarantine(ctx, guild, p.data.id, member);
  return res.ok ? { ok: true, message: `Restored ${res.restored} roles.` } : fail(res.error);
}

async function doUndoCase(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = caseNumber.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  // undoCase also checks the requester has Ban Members / Moderate Members as the case needs.
  const res = await undoCase(ctx, guild, p.data.caseNumber, member);
  return res.ok ? { ok: true, message: `Case #${p.data.caseNumber} undone.` } : fail(res.error);
}

async function doCancelRaid(ctx: BotContext, guild: Guild, raw: unknown) {
  const p = idOnly.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const event = await getOpsEvent(ctx.db, guild.id, p.data.id);
  if (event?.status !== "scheduled") return fail("That raid isn't scheduled anymore.");
  const { cancelled } = await cancelRaidOccurrence(ctx, guild, event, { stopRepeating: false });
  if (!cancelled) return fail("That raid isn't scheduled anymore.");
  return { ok: true, message: `Canceled ${event.title}.` };
}

async function doCloseLfg(ctx: BotContext, guild: Guild, raw: unknown) {
  const p = idOnly.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const post = await getLfgPost(ctx.db, guild.id, p.data.id);
  if (!post || (post.status !== "open" && post.status !== "full"))
    return fail("That group is already closed.");
  const closed = await closeLfg(ctx.db, post.id);
  if (!closed) return fail("That group is already closed.");
  await refreshCard(ctx, guild, closed);
  return { ok: true, message: `Closed ${post.title}.` };
}

async function doUndoBuild(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = buildVersion.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const build = await getQmBuildByVersion(ctx.db, guild.id, p.data.version);
  if (!build) return fail(`There's no build v${p.data.version}.`);
  const res = await undoBuild(ctx, guild, build, member.id, member.user.username);
  return res.ok
    ? {
        ok: true,
        message: `Undid that build: removed ${res.removed}${res.missing ? `, ${res.missing} already gone` : ""}.${undoSettingsNote(res.settings, res.posts, res.deleted)}`,
      }
    : fail(res.error);
}

async function doRunHealth(ctx: BotContext, guild: Guild) {
  const checks = await healthFor(ctx, guild);
  await saveHealthSnapshot(ctx.db, guild.id, checks);
  const problems = checks.filter((c) => c.status !== "ok").length;
  return {
    ok: true,
    message: problems
      ? `Health check done: ${problems} to look at.`
      : "Health check done: all good.",
  };
}

async function doPostVerifyPanel(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = verifyPanelPayload.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const settings = await getGatehouseSettings(ctx.db, guild.id);
  if (!settings.verifyRoleId) return fail("Pick the verified role in Settings → Gatehouse first.");
  const role = guild.roles.cache.get(settings.verifyRoleId);
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!role || role.managed)
    return fail("The verified role is gone or managed. Pick another in Settings.");
  if (
    !me.permissions.has(PermissionFlagsBits.ManageRoles) ||
    role.position >= me.roles.highest.position
  )
    return fail(
      "Garrison's role sits below the verified role. Drag Garrison above it in Server Settings → Roles.",
    );
  const channel = guild.channels.cache.get(p.data.channelId);
  if (!channel?.isSendable() || !channel.isTextBased()) return fail("Pick a text channel.");
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
  if (!channel.permissionsFor(member)?.has(needed)) return fail("You can't post in that channel.");
  if (!channel.permissionsFor(me)?.has([...needed, PermissionFlagsBits.EmbedLinks]))
    return fail("Garrison can't post embeds in that channel.");
  await channel.send(verifyPanel(settings));
  return { ok: true, message: `Posted the Verify button in #${channel.name}.` };
}

/**
 * Post a role menu, or update it where it was last posted. Posting it in another
 * channel moves it: the old message is deleted (it's Garrison's own). Every role
 * must be one a menu may hand out, checked again on every click.
 */
export async function doPostRoleMenu(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
) {
  const p = postRoleMenu.safeParse(raw);
  if (!p.success) return fail("That request wasn't valid.");
  const loaded = await loadMenu(ctx, guild.id, p.data.menuId);
  if (!loaded) return fail("That menu was removed. Refresh the page.");
  const { menu, ent, paused } = loaded;
  if (paused)
    return fail(
      `${menu.name} is paused: this server has more role menus than its plan runs. Remove one or upgrade on the Plan page.`,
    );
  if (!menu.options.length) return fail(`Add at least one role to ${menu.name} before posting it.`);
  const me = guild.members.me ?? (await guild.members.fetchMe());
  if (!me.permissions.has(PermissionFlagsBits.ManageRoles))
    return fail("Garrison needs the Manage Roles permission to run role menus.");
  for (const id of [...menu.options.map((o) => o.roleId), menu.requiredRoleId]) {
    if (!id) continue;
    const role = guild.roles.cache.get(id);
    const problem = menuRoleProblem(
      role ? roleFacts(role) : undefined,
      guild.id,
      me.roles.highest.position,
    );
    // The needed role is only checked for, never handed out.
    if (problem && (id !== menu.requiredRoleId || problem === "missing"))
      return fail(menuRoleProblemText(problem, role ? `@${role.name}` : "a role"));
  }
  const channel = guild.channels.cache.get(p.data.channelId);
  if (!channel?.isSendable() || !channel.isTextBased()) return fail("Pick a text channel.");
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
  if (!channel.permissionsFor(member)?.has(needed)) return fail("You can't post in that channel.");
  if (!channel.permissionsFor(me)?.has(needed)) return fail("Garrison can't post in that channel.");

  const message = roleMenuMessage(menu, ent);
  const before = await getRoleMenuPost(ctx.db, guild.id, menu.id);
  const oldChannel = before ? guild.channels.cache.get(before.channelId) : null;
  const old =
    before && oldChannel?.isTextBased()
      ? await oldChannel.messages.fetch(before.messageId).catch(() => null)
      : null;
  if (old && before?.channelId === channel.id) {
    await old.edit(message);
    return { ok: true, message: `Updated ${menu.name} in #${channel.name}.` };
  }
  const posted = await channel.send(message);
  await recordRoleMenuPost(ctx.db, {
    guildId: guild.id,
    menuId: menu.id,
    channelId: channel.id,
    messageId: posted.id,
  });
  if (old) {
    await old.delete().catch(() => null);
    return { ok: true, message: `Moved ${menu.name} to #${channel.name}.` };
  }
  return { ok: true, message: `Posted ${menu.name} in #${channel.name}.` };
}

/**
 * A member passed the website's verify page: the same checks as the Verify button, and the
 * same questions when the server asks some.
 */
async function doWebVerify(
  ctx: BotContext,
  guild: Guild,
  userId: string,
  raw: unknown,
): Promise<Outcome> {
  const settings = await getGatehouseSettings(ctx.db, guild.id);
  if (!settings.verifyWeb || !settings.verifyRoleId)
    return fail("This server doesn't verify on the website anymore.");
  const member = await guild.members.fetch(userId).catch(() => null);
  if (!member) return fail("Join the server first, then verify.");
  if (questionsOf(settings).length) {
    const p = webAnswers.safeParse(raw);
    if (!p.success) return fail("Your answers didn't arrive whole. Try again.");
    return receiveAnswers(ctx, member, p.data.answers ?? {});
  }
  const message = await verifyMember(ctx, member);
  return { ok: message.startsWith("Verified") || message.startsWith("You're already"), message };
}

/** Staff decide on verification answers from the dashboard (managers only). */
async function doVerifyDecide(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  const p = verifyDecision.safeParse(raw);
  if (!p.success) return fail("That decision wasn't valid.");
  return decideAnswers(ctx, guild, p.data.id, p.data.approve, member.user.username);
}

/** Owner only, checked here against Discord: anti-nuke is the guard against rogue admins. */
async function doAntiNuke(ctx: BotContext, guild: Guild, member: GuildMember, raw: unknown) {
  if (member.id !== guild.ownerId) return fail("Only the server owner can change anti-nuke.");
  const p = antiNuke.safeParse(raw);
  if (!p.success) return fail("Those anti-nuke settings weren't valid.");
  const trusted = [...new Set(p.data.trustedIds)];
  await updateGatehouseSettings(ctx.db, guild.id, {
    antiNukeEnabled: p.data.enabled,
    antiNukeTrustedIds: trusted,
    nukeDeleteThreshold: p.data.deleteThreshold,
    nukeBanThreshold: p.data.banThreshold,
  });
  invalidateGatehouseSettings(guild.id);
  return {
    ok: true,
    message: `Anti-nuke ${p.data.enabled ? "on" : "off"} · ${trusted.length} trusted · deletes ${p.data.deleteThreshold} / bans ${p.data.banThreshold} per minute.`,
  };
}

export async function runDashboardAction(
  ctx: BotContext,
  client: Client<true>,
  action: DashboardAction,
): Promise<Outcome> {
  const guild = client.guilds.cache.get(action.guildId);
  if (!guild) return fail("Garrison isn't in that server anymore.");
  const paused = ctx.controls?.paused(action.guildId, { action: action.kind });
  if (paused) return fail(pausedText(paused));
  // Garrison staff, from /staff: not a member of the server, so no member checks. Staff only.
  if (action.kind.startsWith("staff_")) {
    if (!(await isStaff(ctx.db, action.requestedById)))
      return fail("Only Garrison staff can ask for that.");
    switch (action.kind) {
      case "staff_health":
        return doRunHealth(ctx, guild);
      case "staff_leave":
        await guild.leave();
        ctx.logger.info("Left a server at staff's request", {
          guildId: guild.id,
          staffId: action.requestedById,
        });
        return { ok: true, message: "Garrison left the server." };
      default:
        return fail("Garrison doesn't know that staff request.");
    }
  }
  // Website verification is asked for by the member themself, not a manager.
  if (action.kind === "web_verify")
    return doWebVerify(ctx, guild, action.requestedById, action.payload);
  // Joining and leaving groups and raids act only on the person asking: any member may.
  const member = SELF_SERVICE.has(action.kind)
    ? await guild.members.fetch(action.requestedById).catch(() => null)
    : await requester(ctx, guild, action.requestedById, action.kind);
  if (!member && SELF_SERVICE.has(action.kind)) return fail("You're not in that server anymore.");
  if (!member)
    return fail(
      MANAGER_REQUEST_KINDS.has(action.kind)
        ? "That needs Administrator in this server."
        : "You no longer have Administrator or editor access in this server.",
    );
  switch (action.kind) {
    case "create_raid":
      return doCreateRaid(ctx, guild, member, action.payload);
    case "move_signup":
      return doMoveSignup(ctx, guild, action.payload);
    case "call_signups":
      return doCallSignups(ctx, guild, action.payload);
    case "lockdown_start":
      return doLockdownStart(ctx, guild, member, action.payload);
    case "lockdown_end":
      return doLockdownEnd(ctx, guild, member);
    case "release_quarantine":
      return doReleaseQuarantine(ctx, guild, member, action.payload);
    case "undo_case":
      return doUndoCase(ctx, guild, member, action.payload);
    case "undo_cases": {
      const p = caseNumbers.safeParse(action.payload);
      if (!p.success) return fail("That request wasn't valid.");
      return each(
        p.data.caseNumbers.map(String),
        (n) => doUndoCase(ctx, guild, member, { caseNumber: Number(n) }),
        (n) => `Undid ${n} ${n === 1 ? "case" : "cases"}.`,
        (n) => `#${n}: `,
      );
    }
    case "cancel_raid":
      return doCancelRaid(ctx, guild, action.payload);
    case "close_lfg":
      return doCloseLfg(ctx, guild, action.payload);
    case "undo_build":
      return doUndoBuild(ctx, guild, member, action.payload);
    case "run_health":
      return doRunHealth(ctx, guild);
    case "economy_adjust": {
      const p = economyAdjust.safeParse(action.payload);
      if (!p.success) return fail("That change wasn't valid.");
      return staffAdjust(ctx, guild, p.data, { id: member.id, name: member.user.username });
    }
    case "economy_buy": {
      const p = economyBuy.safeParse(action.payload);
      if (!p.success) return fail("That item wasn't valid.");
      return buy(ctx, guild, member, p.data.itemId, p.data.answer);
    }
    case "economy_purchase": {
      const p = economyPurchase.safeParse(action.payload);
      if (!p.success) return fail("That decision wasn't valid.");
      return decidePurchase(ctx, guild, p.data.id, p.data.done, {
        id: member.id,
        name: member.user.username,
      });
    }
    case "verify_decide":
      return doVerifyDecide(ctx, guild, member, action.payload);
    case "post_verify_panel":
      return doPostVerifyPanel(ctx, guild, member, action.payload);
    case "anti_nuke":
      return doAntiNuke(ctx, guild, member, action.payload);
    case "mod_action":
      return doModAction(ctx, guild, member, action.payload);
    case "purge":
      return doPurge(ctx, guild, member, action.payload);
    case "create_lfg":
      return doCreateLfg(ctx, guild, member, action.payload);
    case "lfg_join":
      return doLfgJoin(ctx, guild, member, action.payload);
    case "lfg_leave":
      return doLfgLeave(ctx, guild, member, action.payload);
    case "raid_signup":
      return doRaidSignup(ctx, guild, member, action.payload);
    case "raid_withdraw":
      return doRaidWithdraw(ctx, guild, member, action.payload);
    case "raid_answer":
      return doRaidAnswer(ctx, guild, member, action.payload);
    case "post_lineup":
      return doPostLineup(ctx, guild, action.payload);
    case "qm_plan":
      return doQmPlan(ctx, guild, member, action.payload);
    case "qm_chat":
      return doQmChat(ctx, guild, member, action.payload, action.id);
    case "qm_apply":
      return doQmApply(ctx, guild, member, action.payload);
    case "qm_cancel":
      return doQmCancel(ctx, guild, action.payload);
    case "qm_remove":
      return doQmRemove(ctx, guild, member, action.payload);
    case "qm_edit":
      return doQmEdit(ctx, guild, member, action.payload);
    case "post_role_menu":
      return doPostRoleMenu(ctx, guild, member, action.payload);
    case "bot_profile":
      return applyBotProfile(ctx, guild, action.payload);
    case "post_message":
      return postMessageNow(ctx, guild, member, action.payload);
    case "post_ticket_panel":
      return doPostTicketPanel(ctx, guild, member, action.payload);
    case "ticket_action":
      return doTicketAction(ctx, guild, member, action.payload);
    case "ticket_reply":
      return doTicketReply(ctx, guild, member, action.payload);
    case "ticket_bulk": {
      const p = ticketBulk.safeParse(action.payload);
      if (!p.success) return fail("That request wasn't valid.");
      const { op, reason } = p.data;
      return each(
        p.data.ticketIds,
        (ticketId) => doTicketAction(ctx, guild, member, { ticketId, op, reason }),
        (n) => `${op === "claim" ? "Claimed" : "Closed"} ${n} ${n === 1 ? "ticket" : "tickets"}.`,
      );
    }
    case "start_giveaway":
      return doStartGiveaway(ctx, guild, member, action.payload);
    case "giveaway_action":
      return doGiveawayAction(ctx, guild, action.payload);
    case "test_alert":
      return doTestAlert(ctx, guild, member, action.payload);
    case "backup_create":
      return doBackupCreate(ctx, guild, member);
    case "backup_restore":
      return doBackupRestore(ctx, guild, member, action.payload);
    case "season_start":
      return doSeasonStart(ctx, guild, member, action.payload);
    case "ranks_import":
      return doRanksImport(ctx, guild, member, action.payload);
    case "ranks_import_undo":
      return doRanksImportUndo(ctx, guild, member, action.payload);
    case "tournament_create":
      return doTournamentCreate(ctx, guild, member, action.payload);
    case "tournament_start":
      return doTournamentStart(ctx, guild, action.payload);
    case "tournament_confirm":
      return doTournamentConfirm(ctx, guild, member, action.payload);
    case "tournament_cancel":
      return doTournamentCancel(ctx, guild, action.payload);
    case "scrim_cancel":
      return doScrimCancel(ctx, guild, action.payload);
    case "template_save":
      return doTemplateSave(ctx, guild, member, action.payload);
    case "template_apply":
      return doTemplateApply(ctx, guild, member, action.payload);
    case "post_application_panel":
      return doPostApplicationPanel(ctx, guild, member, action.payload);
    case "application_decide":
      return doApplicationDecide(ctx, guild, member, action.payload);
    case "suggestion_status":
      return doSuggestionStatus(ctx, guild, member, action.payload);
    case "post_suggestion_panel":
      return doPostSuggestionPanel(ctx, guild, member, action.payload);
    case "post_lfg_panel":
      return doPostLfgPanel(ctx, guild, member, action.payload);
    case "post_shop_panel":
      return doPostShopPanel(ctx, guild, member, action.payload);
    case "post_stream_panel":
      return doPostStreamPanel(ctx, guild, member, action.payload);
    case "stream_request_decide":
      return doStreamRequestDecide(ctx, guild, member, action.payload);
    default:
      return fail("Garrison doesn't know that request.");
  }
}

/**
 * Which requests must wait for each other: a server's requests run in order, and its AI
 * assistant messages in a lane of their own, because a reply can take a minute or more.
 * Different servers never wait for each other.
 */
export function actionLane(action: Pick<DashboardAction, "guildId" | "kind">) {
  return action.kind === "qm_chat" ? `${action.guildId}:ai` : action.guildId;
}

/** Expiring old requests is a write of its own; once a minute is plenty (they last 10). */
const EXPIRE_EVERY_MS = 60_000;
let lastExpiry = 0;

export async function processDashboardActions(ctx: BotContext, client: Client<true>) {
  const now = new Date();
  const expire = now.getTime() - lastExpiry >= EXPIRE_EVERY_MS;
  if (expire) lastExpiry = now.getTime();
  const lanes = new Map<string, DashboardAction[]>();
  for (const action of await claimDashboardActions(ctx.db, 10, now, { expire })) {
    const key = actionLane(action);
    lanes.set(key, [...(lanes.get(key) ?? []), action]);
  }
  await Promise.all(
    [...lanes.values()].map(async (lane) => {
      for (const action of lane) await runAndFinish(ctx, client, action);
    }),
  );
}

/**
 * How long a request may run before the page is told it failed, rather than waiting until it
 * expires (ACTION_TTL_MS, 10 minutes). An AI assistant message may take up to 5.5 minutes
 * (CHAT_DEADLINE_MS); everything else takes seconds. The work isn't stopped: a reply that
 * lands later still shows in the chat.
 */
export const ACTION_DEADLINE_MS = { ai: 8 * 60_000, other: 2 * 60_000 } as const;
const AI_KINDS = new Set<string>(["qm_chat", "qm_plan", "qm_apply"]);

export function actionDeadline(kind: string) {
  return AI_KINDS.has(kind) ? ACTION_DEADLINE_MS.ai : ACTION_DEADLINE_MS.other;
}

/** The request's work, or a failure when it runs past its deadline. */
export async function withinDeadline(
  work: Promise<Outcome>,
  ms: number,
  late: () => Outcome,
): Promise<Outcome> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<Outcome>((resolve) => {
    timer = setTimeout(() => resolve(late()), ms);
  });
  try {
    return await Promise.race([work, deadline]);
  } finally {
    clearTimeout(timer);
  }
}

async function runAndFinish(ctx: BotContext, client: Client<true>, action: DashboardAction) {
  let outcome: Outcome;
  try {
    outcome = await withinDeadline(
      runDashboardAction(ctx, client, action),
      actionDeadline(action.kind),
      () => {
        ctx.logger.error("Dashboard request ran past its deadline", {
          actionId: action.id,
          kind: action.kind,
          guildId: action.guildId,
          userId: action.requestedById,
        });
        return fail(
          action.kind === "qm_chat"
            ? "The AI assistant is taking too long to answer. Try again; if a reply shows up first, it finished after all."
            : "Garrison is taking too long on this. Try again in a minute.",
        );
      },
    );
  } catch (error) {
    const ref = newRefCode();
    ctx.logger.error("Dashboard action failed", {
      ref,
      actionId: action.id,
      kind: action.kind,
      guildId: action.guildId,
      userId: action.requestedById,
      error,
    });
    outcome = fail(`Something went wrong. Try again. (Reference ${ref})`);
  }
  await finishDashboardAction(ctx.db, action.id, {
    ok: outcome.ok,
    message: plainOutcome(outcome.message),
  }).catch((error: unknown) =>
    ctx.logger.error("Couldn't record a dashboard request's outcome", {
      actionId: action.id,
      error,
    }),
  );
}
