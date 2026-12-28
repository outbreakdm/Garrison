import { getWatchSettings, updateWatchSettings, type WatchSettingsPatch } from "@garrison/db";
import { ChannelType, PermissionFlagsBits } from "discord.js";
import { ephemeral } from "../../../commands/builders.js";
import type { Command } from "../../../commands/types.js";
import { cardMessage } from "../../../lib/card.js";
import { dashboardButton } from "../../../lib/dashboard.js";
import { ensureGuild } from "../../../lib/guild-registry.js";
import { DEFAULT_APPEAL_TEXT } from "../copy.js";
import { watchCommand } from "./shared.js";

export const moderation: Command = {
  data: watchCommand(
    "moderation",
    "View or change moderation settings for this server.",
    PermissionFlagsBits.ManageGuild,
  )
    .addChannelOption((o) =>
      o
        .setName("log_channel")
        .setDescription("Channel that gets a log entry for every case")
        .addChannelTypes(ChannelType.GuildText),
    )
    .addBooleanOption((o) =>
      o.setName("dm_members").setDescription("DM members when they're moderated"),
    )
    .addStringOption((o) =>
      o
        .setName("appeal_text")
        .setDescription("How members can appeal, shown in moderation DMs")
        .setMaxLength(300),
    )
    .addBooleanOption((o) => o.setName("clear_log_channel").setDescription("Stop logging cases"))
    .toJSON(),
  async execute(interaction, ctx) {
    await interaction.deferReply(ephemeral);
    await ensureGuild(ctx, interaction.guild);
    const patch: WatchSettingsPatch = {};
    const channel = interaction.options.getChannel("log_channel");
    const dm = interaction.options.getBoolean("dm_members");
    const appeal = interaction.options.getString("appeal_text");
    if (channel) patch.logChannelId = channel.id;
    if (interaction.options.getBoolean("clear_log_channel")) patch.logChannelId = null;
    if (dm !== null) patch.dmMembers = dm;
    if (appeal !== null) patch.appealText = appeal.trim() || null;

    const changed = Object.keys(patch).length > 0;
    const settings = changed
      ? await updateWatchSettings(ctx.db, interaction.guild.id, patch)
      : await getWatchSettings(ctx.db, interaction.guild.id);

    const open = dashboardButton(ctx.appUrl, interaction.guild.id, "/watch");
    await interaction.editReply(
      cardMessage({
        tone: changed ? "go" : "volt",
        title: changed ? "Moderation settings saved" : "Moderation settings",
        facts: [
          {
            label: "Log channel",
            value: settings.logChannelId ? `<#${settings.logChannelId}>` : "Off",
          },
          { label: "DM members", value: settings.dmMembers ? "On" : "Off" },
        ],
        blocks: [
          {
            text: `**Appeal text**\n${settings.appealText ?? `${DEFAULT_APPEAL_TEXT} (the default)`}`,
          },
        ],
        actions: open ? [open] : undefined,
        module: "watch",
      }),
    );
  },
};
