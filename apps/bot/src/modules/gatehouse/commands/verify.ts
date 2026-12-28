import { getGatehouseSettings, updateGatehouseSettings, waitingVerifyAnswers } from "@garrison/db";
import { ButtonBuilder, ButtonStyle, ChannelType, PermissionFlagsBits } from "discord.js";
import { ephemeral, guildCommand } from "../../../commands/builders.js";
import type { ButtonHandler, Command } from "../../../commands/types.js";
import { cardReply, notice } from "../../../lib/card.js";
import { dashboardButton } from "../../../lib/dashboard.js";
import { ensureGuild } from "../../../lib/guild-registry.js";
import { VERIFY_BUTTON_ID, verifyPanel } from "../embeds.js";
import { questionsForm, questionsOf } from "../questions.js";
import { invalidateGatehouseSettings, verifyMember, verifyReady } from "../service.js";

export const verify: Command = {
  data: guildCommand(
    "verify",
    "Set up the verification button that lets new members in.",
    PermissionFlagsBits.ManageGuild,
  )
    .addSubcommand((s) =>
      s
        .setName("setup")
        .setDescription("Post a Verify button that gives a role")
        .addRoleOption((o) =>
          o.setName("role").setDescription("Role verified members get").setRequired(true),
        )
        .addChannelOption((o) =>
          o
            .setName("channel")
            .setDescription("Where to post the button")
            .addChannelTypes(ChannelType.GuildText)
            .setRequired(true),
        )
        .addIntegerOption((o) =>
          o
            .setName("min_account_age_days")
            .setDescription("Turn away accounts younger than this (default: 0)")
            .setMinValue(0)
            .setMaxValue(365),
        ),
    )
    .addSubcommand((s) =>
      s.setName("off").setDescription("Turn verification off. Existing buttons stop working"),
    )
    .toJSON(),
  async execute(interaction, ctx) {
    await interaction.deferReply(ephemeral);
    await ensureGuild(ctx, interaction.guild);
    if (interaction.options.getSubcommand() === "off") {
      await updateGatehouseSettings(ctx.db, interaction.guild.id, { verifyRoleId: null });
      invalidateGatehouseSettings(interaction.guild.id);
      await interaction.editReply(
        notice("Verification is off. Delete the old Verify message when you're ready.", "go"),
      );
      return;
    }

    const role = interaction.options.getRole("role", true);
    const channel = interaction.options.getChannel("channel", true, [ChannelType.GuildText]);
    const minAge = interaction.options.getInteger("min_account_age_days") ?? 0;
    const me = interaction.guild.members.me ?? (await interaction.guild.members.fetchMe());

    if (role.managed || role.id === interaction.guild.roles.everyone.id) {
      await interaction.editReply(
        notice(
          `<@&${role.id}> is managed by Discord or an integration. Pick a normal role.`,
          "alert",
        ),
      );
      return;
    }
    if (
      !me.permissions.has(PermissionFlagsBits.ManageRoles) ||
      role.position >= me.roles.highest.position
    ) {
      await interaction.editReply(
        notice(
          `Garrison can't give <@&${role.id}>: its role sits below it. Drag Garrison above it in Server Settings → Roles.`,
          "alert",
        ),
      );
      return;
    }
    if (
      !channel
        .permissionsFor(me)
        ?.has([PermissionFlagsBits.SendMessages, PermissionFlagsBits.EmbedLinks])
    ) {
      await interaction.editReply(
        notice(
          `Garrison can't post in <#${channel.id}>. Give it Send Messages and Embed Links there.`,
          "alert",
        ),
      );
      return;
    }

    await updateGatehouseSettings(ctx.db, interaction.guild.id, {
      verifyRoleId: role.id,
      verifyMinAccountAgeDays: minAge,
    });
    invalidateGatehouseSettings(interaction.guild.id);
    const settings = await getGatehouseSettings(ctx.db, interaction.guild.id);
    await channel.send(verifyPanel(settings));
    const open = dashboardButton(ctx.appUrl, interaction.guild.id, "/gatehouse?tab=verification");
    await interaction.editReply(
      cardReply({
        tone: "go",
        title: "Verification saved",
        blocks: [
          {
            text: `The Verify button is up in <#${channel.id}> and gives <@&${role.id}>.`,
          },
        ],
        actions: open ? [open] : undefined,
        module: "gatehouse",
      }),
    );
  },
};

export const verifyButton: ButtonHandler = {
  prefix: VERIFY_BUTTON_ID,
  async execute(interaction, ctx) {
    const settings = await getGatehouseSettings(ctx.db, interaction.guildId);
    // Website verification: a link to the page, where a captcha may run first.
    if (settings.verifyWeb && settings.verifyRoleId && ctx.appUrl) {
      await interaction.reply(
        cardReply({
          title: "Verify on the website",
          blocks: [{ text: "Sign in with Discord and you're in." }],
          actions: [
            new ButtonBuilder()
              .setStyle(ButtonStyle.Link)
              .setLabel("Verify on the website")
              .setURL(`${ctx.appUrl}/verify/${interaction.guildId}`),
          ],
          module: "gatehouse",
        }),
      );
      return;
    }
    // Questions first: checked before the form opens, so nobody answers for nothing.
    const questions = questionsOf(settings);
    if (questions.length) {
      const ready = await verifyReady(ctx, interaction.member);
      if (!ready.ok) {
        await interaction.reply(notice(ready.message, "intel"));
        return;
      }
      if (await waitingVerifyAnswers(ctx.db, interaction.guildId, interaction.user.id)) {
        await interaction.reply(
          notice("Your answers are with the staff. You'll get the role once they approve.", "go"),
        );
        return;
      }
      await interaction.showModal(
        questionsForm(interaction.guildId, questions, settings.verifyIntro),
      );
      return;
    }
    await interaction.deferReply(ephemeral);
    const result = await verifyMember(ctx, interaction.member);
    await interaction.editReply(
      notice(result, result === "Verified. Welcome in." ? "go" : "intel"),
    );
  },
};
