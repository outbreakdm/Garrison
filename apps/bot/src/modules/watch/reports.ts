import {
  closeReport,
  fileReport,
  getReport,
  getReportSettings,
  getWatchSettings,
  type MemberReport,
  REPORT_LIMITS,
  REPORT_STATUS_LABEL,
  reportReasonProblem,
  setReportStaffMessage,
} from "@garrison/db";
import {
  ButtonBuilder,
  ButtonStyle,
  type Guild,
  type GuildMember,
  LabelBuilder,
  type Message,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type User,
} from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { type Card, cardMessage, ts } from "../../lib/card.js";
import { ensureGuild } from "../../lib/guild-registry.js";
import { safeText } from "../../lib/text.js";
import { applyMemberAction, checkMemberAction } from "./service.js";

/**
 * Member reports: Report message, Report user, and /report. The filing is stored, staff get a
 * card with Dismiss, Delete message, Warn and Time out, and those actions go through the same
 * cases and log as the slash commands. Rate limits and duplicates are counted in the database.
 */

export const REPORT_PREFIX = "rp";
export const REPORT_FORM_PREFIX = "rpform";
/** Default timeout from a report card: one hour, the ladder's first step. */
export const REPORT_TIMEOUT_SECONDS = 3600;

export type ReportOutcome = { ok: true; report: MemberReport } | { ok: false; error: string };

const clip = (text: string, max: number) =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text;

export function reportModal(customId: string) {
  return new ModalBuilder()
    .setCustomId(customId)
    .setTitle("Report")
    .addLabelComponents(
      new LabelBuilder()
        .setLabel("What happened")
        .setDescription("Staff see this with the report.")
        .setTextInputComponent(
          new TextInputBuilder()
            .setCustomId("reason")
            .setStyle(TextInputStyle.Paragraph)
            .setMaxLength(REPORT_LIMITS.reason)
            .setRequired(true),
        ),
    );
}

export function reportCard(report: MemberReport): Card {
  const open = report.status === "open";
  const jump =
    report.channelId && report.messageId
      ? `https://discord.com/channels/${report.guildId}/${report.channelId}/${report.messageId}`
      : null;
  const actions = open
    ? [
        new ButtonBuilder()
          .setCustomId(`${REPORT_PREFIX}:dismiss:${report.id}`)
          .setLabel("Dismiss")
          .setStyle(ButtonStyle.Secondary),
        ...(report.messageId
          ? [
              new ButtonBuilder()
                .setCustomId(`${REPORT_PREFIX}:delete:${report.id}`)
                .setLabel("Delete message")
                .setStyle(ButtonStyle.Danger),
            ]
          : []),
        new ButtonBuilder()
          .setCustomId(`${REPORT_PREFIX}:warn:${report.id}`)
          .setLabel("Warn")
          .setStyle(ButtonStyle.Primary),
        new ButtonBuilder()
          .setCustomId(`${REPORT_PREFIX}:timeout:${report.id}`)
          .setLabel("Time out")
          .setStyle(ButtonStyle.Danger),
      ]
    : [];
  return {
    tone: open ? "caution" : "go",
    title: `Report · ${safeText(report.targetTag)}`,
    status: REPORT_STATUS_LABEL[report.status],
    lead: `<@${report.targetId}> · ${ts(report.createdAt)}`,
    facts: [
      { label: "Reported by", value: `<@${report.reporterId}>` },
      { label: "Reason", value: safeText(report.reason) },
      ...(report.snippet ? [{ label: "Message", value: safeText(report.snippet) }] : []),
      ...(jump ? [{ label: "Jump", value: jump }] : []),
      ...(report.caseNumber ? [{ label: "Case", value: `#${report.caseNumber}` }] : []),
    ],
    actions,
    module: "watch",
    ref: `report ${report.id.slice(0, 6)}`,
    at: report.createdAt,
  };
}

async function staffChannel(ctx: BotContext, guild: Guild) {
  const reports = await getReportSettings(ctx.db, guild.id);
  const watch = await getWatchSettings(ctx.db, guild.id);
  const id = reports.channelId ?? watch.logChannelId;
  if (!id) return { reports, channel: null };
  const channel =
    guild.channels.cache.get(id) ?? (await guild.channels.fetch(id).catch(() => null));
  return { reports, channel: channel?.isSendable() ? channel : null };
}

/** File a report and post it for staff. */
export async function submitReport(
  ctx: BotContext,
  guild: Guild,
  reporter: GuildMember,
  target: User,
  reason: string,
  message: Message | null,
): Promise<ReportOutcome> {
  await ensureGuild(ctx, guild);
  const settings = await getReportSettings(ctx.db, guild.id);
  if (!settings.enabled) return { ok: false, error: "Reports aren't on in this server right now." };
  const problem = reportReasonProblem(reason);
  if (problem) return { ok: false, error: problem };
  if (target.bot) return { ok: false, error: "Garrison doesn't take reports about bots." };
  if (target.id === reporter.id) return { ok: false, error: "You can't report yourself." };
  if (target.id === guild.members.me?.id)
    return { ok: false, error: "Garrison can't take a report about itself." };

  const filed = await fileReport(ctx.db, {
    guildId: guild.id,
    reporterId: reporter.id,
    reporterTag: reporter.user.username,
    targetId: target.id,
    targetTag: target.username,
    channelId: message?.channelId ?? null,
    messageId: message?.id ?? null,
    snippet: message?.content ? clip(message.content, REPORT_LIMITS.snippet) : null,
    reason: reason.trim().replace(/\r\n/g, "\n"),
  });
  if (!filed.ok) return filed;

  const { reports, channel } = await staffChannel(ctx, guild);
  if (!channel) {
    ctx.logger.warn("A report had nowhere to go", { guildId: guild.id, reportId: filed.report.id });
    return {
      ok: true,
      report: filed.report,
    };
  }
  const ping =
    reports.staffRoleId && guild.roles.cache.has(reports.staffRoleId) ? reports.staffRoleId : null;
  const card = reportCard(filed.report);
  if (ping) card.lead = `<@&${ping}> · ${card.lead}`;
  try {
    const posted = await channel.send({
      ...cardMessage(card),
      allowedMentions: { parse: [], roles: ping ? [ping] : [] },
    });
    await setReportStaffMessage(ctx.db, filed.report.id, {
      channelId: posted.channelId,
      messageId: posted.id,
    });
  } catch (error) {
    ctx.logger.warn("Could not post a report for staff", { guildId: guild.id, error });
  }
  return { ok: true, report: filed.report };
}

async function refreshCard(guild: Guild, report: MemberReport) {
  if (!report.staffChannelId || !report.staffMessageId) return;
  const channel =
    guild.channels.cache.get(report.staffChannelId) ??
    (await guild.channels.fetch(report.staffChannelId).catch(() => null));
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch(report.staffMessageId).catch(() => null);
  if (message) await message.edit(cardMessage(reportCard(report))).catch(() => null);
}

export async function handleReportAction(
  ctx: BotContext,
  guild: Guild,
  actor: GuildMember,
  id: string,
  action: "dismiss" | "delete" | "warn" | "timeout",
): Promise<{ ok: true; report: MemberReport } | { ok: false; error: string }> {
  const report = await getReport(ctx.db, guild.id, id);
  if (!report) return { ok: false, error: "That report is gone." };
  if (report.status !== "open")
    return {
      ok: false,
      error: `That report was already ${REPORT_STATUS_LABEL[report.status].toLowerCase()}.`,
    };

  if (action === "dismiss") {
    if (!actor.permissions.has(PermissionFlagsBits.ModerateMembers))
      return { ok: false, error: "You need Moderate Members to dismiss a report." };
    const closed = await closeReport(ctx.db, guild.id, id, {
      status: "dismissed",
      handledBy: actor.id,
    });
    if (!closed) return { ok: false, error: "That report was already handled." };
    await refreshCard(guild, closed);
    return { ok: true, report: closed };
  }

  if (action === "delete") {
    if (!actor.permissions.has(PermissionFlagsBits.ManageMessages))
      return { ok: false, error: "You need Manage Messages to delete the reported message." };
    if (!report.channelId || !report.messageId)
      return { ok: false, error: "This report isn't about a message." };
    const channel =
      guild.channels.cache.get(report.channelId) ??
      (await guild.channels.fetch(report.channelId).catch(() => null));
    if (!channel?.isTextBased()) return { ok: false, error: "The channel is gone." };
    const me = guild.members.me ?? (await guild.members.fetchMe());
    if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageMessages))
      return { ok: false, error: "Garrison can't delete messages in that channel." };
    const target = await channel.messages.fetch(report.messageId).catch(() => null);
    if (target) await target.delete().catch(() => null);
    const closed = await closeReport(ctx.db, guild.id, id, {
      status: "message_deleted",
      handledBy: actor.id,
    });
    if (!closed) return { ok: false, error: "That report was already handled." };
    await refreshCard(guild, closed);
    return { ok: true, report: closed };
  }

  if (!actor.permissions.has(PermissionFlagsBits.ModerateMembers))
    return { ok: false, error: "You need Moderate Members to act on a report." };
  const user = await guild.client.users.fetch(report.targetId).catch(() => null);
  if (!user) return { ok: false, error: "That member is gone." };
  const member = await guild.members.fetch(report.targetId).catch(() => null);
  const kind = action === "warn" ? "warn" : "timeout";
  if (kind === "timeout" && !member)
    return { ok: false, error: `<@${report.targetId}> isn't in this server.` };
  const blocked = await checkMemberAction(guild, actor, user, member, kind);
  if (blocked) return { ok: false, error: blocked };
  const result = await applyMemberAction(ctx, {
    guild,
    actor: { id: actor.id, tag: actor.user.username },
    target: user,
    member,
    action: kind,
    reason: `Report: ${report.reason}`.slice(0, 512),
    durationSeconds: kind === "timeout" ? REPORT_TIMEOUT_SECONDS : null,
  });
  if (!result.ok) return result;
  const closed = await closeReport(ctx.db, guild.id, id, {
    status: kind === "warn" ? "warned" : "timed_out",
    handledBy: actor.id,
    caseNumber: result.case.caseNumber,
  });
  if (!closed) return { ok: false, error: "That report was already handled." };
  await refreshCard(guild, closed);
  return { ok: true, report: closed };
}
