import {
  cleanRankDetails,
  entitlements,
  getGuildPlan,
  getLeaderboard,
  getMemberRank,
  getRankDetails,
  getSharedLinks,
  levelForXp,
  listRankRewards,
  memberFields,
  RANK_CARD_LIMITS,
  rankCardForPlan,
  rankDetailLines,
  readRankCard,
  saveRankDetails,
  setRankReward,
  updateRanksSettings,
} from "@garrison/db";
import {
  ActionRowBuilder,
  AttachmentBuilder,
  ChannelType,
  type GuildMember,
  ModalBuilder,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type User,
} from "discord.js";
import { ephemeral, guildCommand } from "../../commands/builders.js";
import type { BotContext, Command, ModalHandler } from "../../commands/types.js";
import { cardMessage, notice, publicNotice } from "../../lib/card.js";
import { dashboardButton } from "../../lib/dashboard.js";
import { ensureGuild } from "../../lib/guild-registry.js";
import { slash } from "../../lib/slash.js";
import { safeText } from "../../lib/text.js";
import { plainLink } from "../barracks/format.js";
import { moneyBoard } from "../economy/commands.js";
import { OFF as ECONOMY_OFF } from "../economy/service.js";
import { rankCardPng } from "./render.js";
import { progressBar, rewardProblem, rewardProblemText } from "./rules.js";
import { cachedRanksSettings, invalidateRanksSettings } from "./service.js";

/** /rank and /leaderboard are open to everyone, so each person gets one every 10 s. */
const LOOKUP_COOLDOWN_MS = 10_000;
const lastLookup = new Map<string, number>();
function rateLimited(userId: string) {
  const now = Date.now();
  if (now - (lastLookup.get(userId) ?? 0) < LOOKUP_COOLDOWN_MS) return true;
  lastLookup.set(userId, now);
  if (lastLookup.size > 50_000) lastLookup.clear();
  return false;
}

const off = () =>
  `Ranks are off in this server. A moderator can turn them on with ${slash("ranks settings")}.`;

export const rank: Command = {
  data: guildCommand("rank", "Show your level and XP, or someone else's.", null)
    .addUserOption((o) => o.setName("user").setDescription("Whose rank to show"))
    .toJSON(),
  async execute(interaction, ctx) {
    if (rateLimited(interaction.user.id)) {
      await interaction.reply(notice("One rank lookup every 10 s.", "caution"));
      return;
    }
    await interaction.deferReply();
    if (!(await cachedRanksSettings(ctx, interaction.guild.id)).enabled) {
      await interaction.editReply(publicNotice(off(), "intel"));
      return;
    }
    const user = interaction.options.getUser("user") ?? interaction.user;
    const r = await getMemberRank(ctx.db, interaction.guild.id, user.id);
    if (!r) {
      await interaction.editReply(publicNotice(`<@${user.id}> hasn't earned any XP yet.`, "intel"));
      return;
    }
    const { intoLevel, needed } = levelForXp(r.xp);
    const member = await interaction.guild.members.fetch(user.id).catch(() => null);
    const png = await rankImage(ctx, interaction.guild.id, user, member, {
      level: r.level,
      position: r.position,
      xpInto: intoLevel,
      xpNeeded: needed,
      totalXp: r.xp,
    }).catch((error: unknown) => {
      ctx.logger.warn("Rank card failed to draw", { guildId: interaction.guild.id, error });
      return null;
    });
    if (png) {
      await interaction.editReply({
        files: [
          new AttachmentBuilder(png, {
            name: "rank.png",
            description: `${user.displayName}'s rank card`,
          }),
        ],
        allowedMentions: { parse: [] },
      });
      return;
    }
    // The text card, if drawing failed.
    await interaction.editReply(
      cardMessage({
        title: safeText(user.displayName),
        status: `Level ${r.level}`,
        lead: `#${r.position} in the server`,
        blocks: [
          {
            text: `\`${progressBar(intoLevel, needed)}\` ${intoLevel} / ${needed} XP to level ${r.level + 1}`,
          },
          {
            text: `**Total XP:** ${r.xp.toLocaleString("en-US")} · **Messages:** ${r.messages.toLocaleString("en-US")}`,
          },
        ],
        module: "ranks",
      }),
    );
  },
};

/** Everything drawn on a member's rank card, by this server's plan and setup. */
async function rankImage(
  ctx: BotContext,
  guildId: string,
  user: User,
  member: GuildMember | null,
  numbers: { level: number; position: number; xpInto: number; xpNeeded: number; totalXp: number },
) {
  const [settings, plan] = await Promise.all([
    cachedRanksSettings(ctx, guildId),
    getGuildPlan(ctx.db, guildId),
  ]);
  const style = rankCardForPlan(readRankCard(settings.card), entitlements(plan));
  const [answers, links] = await Promise.all([
    style.fields.length
      ? getRankDetails(ctx.db, guildId, user.id)
      : Promise.resolve<Record<string, string>>({}),
    style.showLinked || style.fields.some((f) => f.from)
      ? getSharedLinks(ctx.db, guildId, user.id)
      : Promise.resolve([]),
  ]);
  return rankCardPng({
    style,
    name: member?.displayName ?? user.displayName,
    avatarUrl: (member ?? user).displayAvatarURL({ extension: "png", size: 256 }),
    ...numbers,
    details: rankDetailLines(style.fields, answers, links),
    linked: style.showLinked ? links.map((l) => plainLink(l, { proof: false })) : [],
  });
}

/** /rankcard: a member fills in the details their server's rank card shows (Pro). */
export const rankcard: Command = {
  data: guildCommand("rankcard", "Fill in the details on your rank card.", null).toJSON(),
  async execute(interaction, ctx) {
    const [settings, plan] = await Promise.all([
      cachedRanksSettings(ctx, interaction.guild.id),
      getGuildPlan(ctx.db, interaction.guild.id),
    ]);
    if (!settings.enabled) {
      await interaction.reply(notice(off(), "intel"));
      return;
    }
    const style = rankCardForPlan(readRankCard(settings.card), entitlements(plan));
    const typed = memberFields(style.fields);
    if (!typed.length) {
      await interaction.reply(
        notice(
          style.fields.length
            ? `This server's rank card reads your details from game accounts you share here. Link one with ${slash("link")}.`
            : "This server's rank cards have no details to fill in.",
          "intel",
        ),
      );
      return;
    }
    const answers = await getRankDetails(ctx.db, interaction.guild.id, interaction.user.id);
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId("rankcard:edit")
        .setTitle("Your rank card")
        .addComponents(
          typed.map((f) => {
            const input = new TextInputBuilder()
              .setCustomId(f.id)
              .setLabel(f.label)
              .setStyle(TextInputStyle.Short)
              .setMaxLength(RANK_CARD_LIMITS.value)
              .setRequired(false)
              .setValue(answers[f.id] ?? "");
            if (f.hint) input.setPlaceholder(f.hint);
            return new ActionRowBuilder<TextInputBuilder>().addComponents(input);
          }),
        ),
    );
  },
};

export const rankcardModals: ModalHandler = {
  prefix: "rankcard",
  async execute(interaction, ctx) {
    const settings = await cachedRanksSettings(ctx, interaction.guild.id);
    const typed = memberFields(readRankCard(settings.card).fields);
    // Checked against the fields saved now: answers for removed fields are dropped.
    const raw = Object.fromEntries(
      typed.map((f) => {
        let v = "";
        try {
          v = interaction.fields.getTextInputValue(f.id);
        } catch {
          v = "";
        }
        return [f.id, v];
      }),
    );
    await interaction.deferReply(ephemeral);
    await saveRankDetails(
      ctx.db,
      interaction.guild.id,
      interaction.user.id,
      cleanRankDetails(typed, raw),
    );
    await interaction.editReply(notice(`Saved. Your card shows them on ${slash("rank")}.`, "go"));
  },
};

export const leaderboard: Command = {
  data: guildCommand("leaderboard", "Show the server's top 10 by XP, or by coins.", null)
    .addStringOption((o) =>
      o
        .setName("by")
        .setDescription("What to rank by")
        .setRequired(false)
        .addChoices({ name: "XP", value: "xp" }, { name: "Coins", value: "money" }),
    )
    .toJSON(),
  async execute(interaction, ctx) {
    if (rateLimited(interaction.user.id)) {
      await interaction.reply(notice("One rank lookup every 10 s.", "caution"));
      return;
    }
    await interaction.deferReply();
    if (interaction.options.getString("by") === "money") {
      const board = await moneyBoard(ctx, interaction.guild.id);
      if (!board) {
        await interaction.editReply(publicNotice(ECONOMY_OFF, "intel"));
        return;
      }
      await interaction.editReply(
        cardMessage({
          title: "Leaderboard",
          lead: `Most ${board.config.currency.name}`,
          blocks: [{ text: board.lines.join("\n") || "Nobody has any yet." }],
          module: "treasury",
          ref: "top 10",
        }),
      );
      return;
    }
    if (!(await cachedRanksSettings(ctx, interaction.guild.id)).enabled) {
      await interaction.editReply(publicNotice(off(), "intel"));
      return;
    }
    const top = await getLeaderboard(ctx.db, interaction.guild.id, 10);
    if (!top.length) {
      await interaction.editReply(publicNotice("Nobody has XP yet. Start talking.", "intel"));
      return;
    }
    const lines = top.map(
      (m, i) =>
        `${i + 1}. <@${m.userId}> · **level ${m.level}** · ${m.xp.toLocaleString("en-US")} XP`,
    );
    await interaction.editReply(
      cardMessage({
        title: "Leaderboard",
        lead: "Most XP in the server",
        blocks: [{ text: lines.join("\n") }],
        module: "ranks",
        ref: "top 10",
      }),
    );
  },
};

export const ranks: Command = {
  data: guildCommand(
    "ranks",
    "Set up leveling: turn it on, announcements and level rewards.",
    PermissionFlagsBits.ManageGuild,
  )
    .addSubcommand((s) =>
      s
        .setName("settings")
        .setDescription("Turn ranks on or off and choose where level-ups are announced")
        .addBooleanOption((o) => o.setName("enabled").setDescription("Count XP from messages"))
        .addStringOption((o) =>
          o
            .setName("announce")
            .setDescription("Where to announce level-ups")
            .addChoices(
              { name: "In the channel they leveled up in", value: "same_channel" },
              { name: "In one channel", value: "channel" },
              { name: "Don't announce", value: "off" },
            ),
        )
        .addChannelOption((o) =>
          o
            .setName("announce_channel")
            .setDescription("The channel, if announcing in one channel")
            .addChannelTypes(ChannelType.GuildText),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("reward")
        .setDescription("Give a role at a level")
        .addIntegerOption((o) =>
          o
            .setName("level")
            .setDescription("Level")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(500),
        )
        .addRoleOption((o) => o.setName("role").setDescription("Role to give").setRequired(true)),
    )
    .addSubcommand((s) =>
      s
        .setName("unreward")
        .setDescription("Stop giving a role at a level")
        .addIntegerOption((o) =>
          o
            .setName("level")
            .setDescription("Level")
            .setRequired(true)
            .setMinValue(1)
            .setMaxValue(500),
        ),
    )
    .addSubcommand((s) => s.setName("rewards").setDescription("List level rewards"))
    .toJSON(),
  async execute(interaction, ctx) {
    const guild = interaction.guild;
    await interaction.deferReply(ephemeral);
    await ensureGuild(ctx, guild);
    const sub = interaction.options.getSubcommand();

    if (sub === "settings") {
      const enabled = interaction.options.getBoolean("enabled");
      const announce = interaction.options.getString("announce");
      const channel = interaction.options.getChannel("announce_channel");
      const patch: Parameters<typeof updateRanksSettings>[2] = {};
      if (enabled !== null) patch.enabled = enabled;
      if (announce === "off" || announce === "same_channel" || announce === "channel")
        patch.announce = announce;
      if (channel) patch.announceChannelId = channel.id;
      if (
        patch.announce === "channel" &&
        !channel &&
        !(await cachedRanksSettings(ctx, guild.id)).announceChannelId
      ) {
        await interaction.editReply(notice("Pick the channel with announce_channel.", "caution"));
        return;
      }
      const s = Object.keys(patch).length
        ? await updateRanksSettings(ctx.db, guild.id, patch)
        : await cachedRanksSettings(ctx, guild.id);
      invalidateRanksSettings(guild.id);
      const where =
        s.announce === "off"
          ? "Off"
          : s.announce === "channel"
            ? `<#${s.announceChannelId}>`
            : "Where they leveled up";
      const saved = Object.keys(patch).length > 0;
      const open = dashboardButton(ctx.appUrl, guild.id, "/ranks");
      await interaction.editReply(
        cardMessage({
          tone: saved ? "go" : "volt",
          title: saved ? "Ranks settings saved" : "Ranks settings",
          facts: [
            { label: "Ranks", value: s.enabled ? "On" : "Off" },
            { label: "Level-ups", value: where },
          ],
          actions: open ? [open] : undefined,
          module: "ranks",
        }),
      );
      return;
    }

    if (sub === "reward") {
      const level = interaction.options.getInteger("level", true);
      const role = interaction.options.getRole("role", true);
      const me = guild.members.me ?? (await guild.members.fetchMe());
      const facts = {
        id: role.id,
        name: role.name,
        managed: role.managed,
        position: role.position,
        permissions: BigInt(role.permissions.valueOf()),
      };
      const problem = rewardProblem(facts, guild.roles.everyone.id, me.roles.highest.position);
      if (problem) {
        await interaction.editReply(notice(rewardProblemText(problem, facts), "intel"));
        return;
      }
      await setRankReward(ctx.db, guild.id, level, role.id);
      await interaction.editReply(
        notice(`Saved. Members get <@&${role.id}> at level ${level}.`, "go"),
      );
      return;
    }

    if (sub === "unreward") {
      const level = interaction.options.getInteger("level", true);
      await setRankReward(ctx.db, guild.id, level, null);
      await interaction.editReply(notice(`Saved. No reward at level ${level}.`, "go"));
      return;
    }

    const rewards = await listRankRewards(ctx.db, guild.id);
    await interaction.editReply(
      notice(
        rewards.length
          ? rewards.map((r) => `Level ${r.level}: <@&${r.roleId}>`).join("\n")
          : `No level rewards. Add one with ${slash("ranks reward")}.`,
        "intel",
      ),
    );
  },
};
