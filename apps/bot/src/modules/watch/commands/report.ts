import {
  ApplicationCommandType,
  ContextMenuCommandBuilder,
  InteractionContextType,
  type MessageContextMenuCommandInteraction,
  type UserContextMenuCommandInteraction,
} from "discord.js";
import { ephemeral, guildCommand } from "../../../commands/builders.js";
import type {
  ButtonHandler,
  Command,
  ContextCommand,
  ModalHandler,
} from "../../../commands/types.js";
import { cardReply, notice } from "../../../lib/card.js";
import {
  handleReportAction,
  REPORT_FORM_PREFIX,
  REPORT_PREFIX,
  reportModal,
  submitReport,
} from "../reports.js";

const sent = (ok: boolean, text: string) =>
  cardReply({
    tone: ok ? "go" : "caution",
    title: ok ? "Report sent" : "Not sent",
    blocks: [{ text }],
    module: "watch",
  });

async function openReport(
  interaction:
    | MessageContextMenuCommandInteraction<"cached">
    | UserContextMenuCommandInteraction<"cached">,
  customId: string,
) {
  await interaction.showModal(reportModal(customId));
}

export const report: Command = {
  data: guildCommand("report", "Report a member, or a message, to staff.", null)
    .addUserOption((o) => o.setName("user").setDescription("Who to report").setRequired(true))
    .addStringOption((o) =>
      o.setName("reason").setDescription("What happened").setRequired(true).setMaxLength(500),
    )
    .addStringOption((o) =>
      o
        .setName("message")
        .setDescription("A message link, if the report is about one")
        .setRequired(false)
        .setMaxLength(200),
    )
    .toJSON(),
  async execute(interaction, ctx) {
    const target = interaction.options.getUser("user", true);
    const reason = interaction.options.getString("reason", true);
    const link = interaction.options.getString("message");
    await interaction.deferReply(ephemeral);
    let message = null;
    if (link) {
      const hit = link.match(/channels\/(\d+)\/(\d+)\/(\d+)/);
      const channelId = hit?.[2];
      const messageId = hit?.[3];
      if (!hit || hit[1] !== interaction.guildId || !channelId || !messageId) {
        await interaction.editReply(notice("That isn't a message link from this server.", "alert"));
        return;
      }
      const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
      if (channel?.isTextBased())
        message = await channel.messages.fetch(messageId).catch(() => null);
    }
    const outcome = await submitReport(
      ctx,
      interaction.guild,
      interaction.member,
      target,
      reason,
      message,
    );
    await interaction.editReply(
      sent(
        outcome.ok,
        outcome.ok
          ? "Staff have the report. Garrison doesn't tell the other member who sent it."
          : outcome.error,
      ),
    );
  },
};

export const reportMessage: ContextCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Report message")
    .setType(ApplicationCommandType.Message)
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
  async execute(interaction) {
    if (!interaction.isMessageContextMenuCommand()) return;
    await openReport(
      interaction,
      `${REPORT_FORM_PREFIX}:msg:${interaction.targetMessage.channelId}:${interaction.targetMessage.id}`,
    );
  },
};

export const reportUser: ContextCommand = {
  data: new ContextMenuCommandBuilder()
    .setName("Report user")
    .setType(ApplicationCommandType.User)
    .setContexts(InteractionContextType.Guild)
    .toJSON(),
  async execute(interaction) {
    if (!interaction.isUserContextMenuCommand()) return;
    await openReport(interaction, `${REPORT_FORM_PREFIX}:user:${interaction.targetUser.id}`);
  },
};

export const reportModalHandler: ModalHandler = {
  prefix: REPORT_FORM_PREFIX,
  async execute(interaction, ctx) {
    const reason = interaction.fields.getTextInputValue("reason");
    await interaction.deferReply(ephemeral);
    const parts = interaction.customId.split(":");
    let target = null as Awaited<ReturnType<typeof interaction.client.users.fetch>> | null;
    let message = null;
    if (parts[1] === "msg" && parts[2] && parts[3]) {
      const channel = await interaction.guild.channels.fetch(parts[2]).catch(() => null);
      if (channel?.isTextBased())
        message = await channel.messages.fetch(parts[3]).catch(() => null);
      target = message?.author ?? null;
    } else if (parts[1] === "user" && parts[2]) {
      target = await interaction.client.users.fetch(parts[2]).catch(() => null);
    }
    if (!target) {
      await interaction.editReply(notice("That message or member is gone.", "alert"));
      return;
    }
    const outcome = await submitReport(
      ctx,
      interaction.guild,
      interaction.member,
      target,
      reason,
      message,
    );
    await interaction.editReply(
      sent(
        outcome.ok,
        outcome.ok
          ? "Staff have the report. Garrison doesn't tell the other member who sent it."
          : outcome.error,
      ),
    );
  },
};

export const reportButtons: ButtonHandler = {
  prefix: REPORT_PREFIX,
  async execute(interaction, ctx) {
    const [, action, id] = interaction.customId.split(":");
    if (
      !id ||
      (action !== "dismiss" && action !== "delete" && action !== "warn" && action !== "timeout")
    )
      return;
    await interaction.deferReply(ephemeral);
    const result = await handleReportAction(ctx, interaction.guild, interaction.member, id, action);
    await interaction.editReply(
      notice(
        result.ok
          ? action === "dismiss"
            ? "Report dismissed."
            : action === "delete"
              ? "Message deleted."
              : action === "warn"
                ? `Warning applied to ${result.report.targetTag}.`
                : `Timeout applied to ${result.report.targetTag} for 1 h.`
          : result.error,
        result.ok ? "go" : "alert",
      ),
    );
  },
};
