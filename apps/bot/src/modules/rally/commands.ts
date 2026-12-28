import {
  capacity,
  claimRallyNotify,
  closeLfg,
  createLfgPost,
  findOpenLfgByHost,
  getLfgPost,
  joinLfg,
  type LfgPost,
  leaveLfg,
  listActiveMembers,
  listOpenLfg,
  markLfgRepeated,
  renderWording,
  setLfgMessage,
} from "@garrison/db";
import {
  ButtonBuilder,
  ButtonStyle,
  type Guild,
  PermissionFlagsBits,
  type SendableChannels,
} from "discord.js";
import { ephemeral, guildCommand } from "../../commands/builders.js";
import type { BotContext, ButtonHandler, Command } from "../../commands/types.js";
import { cardEdit, cardMessage, cardReply, notice, publicNotice } from "../../lib/card.js";
import { ensureGuild } from "../../lib/guild-registry.js";
import { slash } from "../../lib/slash.js";
import { lfgCard, RALLY_PREFIX, safeText } from "./card.js";
import { hostButton } from "./host.js";
import { keepLfgPanelLast } from "./panel.js";
import { LIFETIME_AFTER_START_MS, matchSlot, parseSlots, parseStart } from "./parse.js";
import { announceFullSquad, refreshCard, syncVoiceAccess } from "./service.js";
import { cachedTemplates, findTemplate, postWording } from "./templates.js";

const TITLE_MAX = 80;
const NOTE_MAX = 120;

export const lfg: Command = {
  data: guildCommand("lfg", "Find a group: post an LFG card people can join.", null)
    .addSubcommand((s) =>
      s
        .setName("create")
        .setDescription("Post a group in this channel")
        .addStringOption((o) =>
          o
            .setName("title")
            .setDescription('What you\'re running, e.g. "Mythic+ 12 · Ara-Kara"')
            .setRequired(true)
            .setMaxLength(TITLE_MAX),
        )
        .addStringOption((o) =>
          o
            .setName("template")
            .setDescription("One of this server's templates, like Mythic+ or Ranked")
            .setAutocomplete(true)
            .setMaxLength(32),
        )
        .addIntegerOption((o) =>
          o
            .setName("size")
            .setDescription("Players including you, if you don't list roles (default: 5)")
            .setMinValue(2)
            .setMaxValue(40),
        )
        .addStringOption((o) =>
          o
            .setName("roles")
            .setDescription('Slots by role, e.g. "Tank 1, Healer 1, DPS 3"')
            .setMaxLength(120),
        )
        .addStringOption((o) =>
          o
            .setName("my_role")
            .setDescription("Your role, if you listed roles (default: the first)")
            .setMaxLength(20),
        )
        .addStringOption((o) =>
          o
            .setName("starts")
            .setDescription('"now", or a time from now like 10m or 2h')
            .setMaxLength(16),
        )
        .addStringOption((o) =>
          o
            .setName("note")
            .setDescription('Requirements, e.g. "rank Gold+"')
            .setMaxLength(NOTE_MAX),
        )
        .addBooleanOption((o) =>
          o
            .setName("repeat_weekly")
            .setDescription("Post this group again every week at the same time"),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("close")
        .setDescription("Close your open group")
        .addBooleanOption((o) =>
          o
            .setName("stop_repeating")
            .setDescription("For a weekly group: don't post it again next week"),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("Show open groups in this server"))
    .toJSON(),
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    const guild = interaction.guild;

    if (sub === "list") {
      await interaction.deferReply(ephemeral);
      await ensureGuild(ctx, guild);
      const posts = await listOpenLfg(ctx.db, guild.id);
      if (!posts.length) {
        await interaction.editReply(
          notice(`No open groups. Post one with ${slash("lfg create")}.`, "intel"),
        );
        return;
      }
      const lines = await Promise.all(
        posts.slice(0, 15).map(async (p) => {
          const filled = (await listActiveMembers(ctx.db, p.id)).length;
          const link = p.messageId
            ? `https://discord.com/channels/${guild.id}/${p.channelId}/${p.messageId}`
            : `<#${p.channelId}>`;
          return `- [${safeText(p.title)}](${link}) · **${filled}/${capacity(p.slots)}** · <@${p.hostId}>`;
        }),
      );
      await interaction.editReply(
        cardReply({
          title: `${posts.length} open ${posts.length === 1 ? "group" : "groups"}`,
          blocks: [{ text: lines.join("\n") }],
          module: "rally",
          ref: posts.length > 15 ? "first 15" : undefined,
        }),
      );
      return;
    }

    if (sub === "close") {
      await interaction.deferReply(ephemeral);
      await ensureGuild(ctx, guild);
      const mine = await findOpenLfgByHost(ctx.db, guild.id, interaction.user.id);
      const closed = mine ? await closeLfg(ctx.db, mine.id) : null;
      if (!closed) {
        await interaction.editReply(notice("You don't have an open group.", "intel"));
        return;
      }
      await refreshCard(ctx, guild, closed);
      const stop = closed.repeatWeekly && interaction.options.getBoolean("stop_repeating") === true;
      if (stop) await markLfgRepeated(ctx.db, closed.id);
      await interaction.editReply(weeklyCloseReply(closed, stop));
      return;
    }

    const channel = interaction.channel;
    if (!channel?.isSendable()) {
      await interaction.reply(notice("Garrison can't post in this channel.", "alert"));
      return;
    }
    await interaction.deferReply();
    await ensureGuild(ctx, guild);
    const { templates } = await cachedTemplates(ctx, guild.id);
    const picked = interaction.options.getString("template");
    const template = findTemplate(templates, picked);
    if (picked && !template) {
      await interaction.editReply(
        publicNotice(
          templates.length
            ? `No template called "${safeText(picked)}". Pick one from the list.`
            : "This server has no templates yet. A moderator can add them on the dashboard.",
          "caution",
        ),
      );
      return;
    }
    if (template?.channelIds.length && !template.channelIds.includes(channel.id)) {
      await interaction.editReply(
        publicNotice(
          `${safeText(template.name)} groups go in ${template.channelIds.map((c) => `<#${c}>`).join(", ")}.`,
          "intel",
        ),
      );
      return;
    }
    // What the player typed wins; otherwise the template's defaults.
    const typedRoles = interaction.options.getString("roles");
    const typedSize = interaction.options.getInteger("size");
    const slots = parseSlots(
      typedRoles ?? (typedSize ? null : (template?.roles ?? null)),
      typedSize ?? template?.size ?? null,
    );
    if (!slots.ok) {
      await interaction.editReply(publicNotice(slots.error, "alert"));
      return;
    }
    const start = parseStart(interaction.options.getString("starts"));
    if (!start.ok) {
      await interaction.editReply(publicNotice(start.error, "alert"));
      return;
    }
    const hostSlot = matchSlot(slots.value, interaction.options.getString("my_role"));
    if (hostSlot === null) {
      await interaction.editReply(
        publicNotice(
          `Pick your role from: ${slots.value.map((g) => g.name).join(", ")}.`,
          "caution",
        ),
      );
      return;
    }

    const post = await createLfgPost(ctx.db, {
      guildId: guild.id,
      channelId: channel.id,
      hostId: interaction.user.id,
      hostSlot,
      title: interaction.options.getString("title", true).trim(),
      note: interaction.options.getString("note")?.trim() || null,
      slots: slots.value,
      startsAt: start.value,
      expiresAt: new Date(
        start.value.getTime() +
          (template ? template.lifetimeHours * 3_600_000 : LIFETIME_AFTER_START_MS),
      ),
      templateId: template?.id ?? null,
      wording: template ? { ...template.wording, voice: template.voice } : null,
      repeatWeekly: interaction.options.getBoolean("repeat_weekly") === true,
    });
    if (!post) {
      await interaction.editReply(
        publicNotice(
          `You already have an open group. Close it with ${slash("lfg close")} first.`,
          "caution",
        ),
      );
      return;
    }
    const members = await listActiveMembers(ctx.db, post.id);
    await interaction.editReply(cardMessage(lfgCard(post, members)));
    const sent = await interaction.fetchReply();
    if (sent) await setLfgMessage(ctx.db, post.id, sent.id);
    if (template?.notifyRoleId && sent)
      await notifyTemplateRole(ctx, guild, channel, post, template.notifyRoleId, sent.url);
    // The LFG panel, if it lives here and follows the groups, goes back under this one.
    if (sent) await keepLfgPanelLast(ctx, guild, channel.id);
  },
  async autocomplete(interaction, ctx) {
    const focused = interaction.options.getFocused(true);
    if (focused.name !== "template") {
      await interaction.respond([]);
      return;
    }
    const { templates } = await cachedTemplates(ctx, interaction.guildId);
    const q = focused.value.trim().toLowerCase();
    await interaction.respond(
      templates
        .filter((t) => !t.channelIds.length || t.channelIds.includes(interaction.channelId))
        .filter((t) => `${t.name} ${t.game ?? ""}`.toLowerCase().includes(q))
        .slice(0, 25)
        .map((t) => ({
          name: (t.game ? `${t.name} · ${t.game}` : t.name).slice(0, 100),
          value: t.id,
        })),
    );
  },
};

/**
 * Pro: tell a template's role a group is up. One ping per template every 15
 * minutes, only that role, and only if Discord lets Garrison mention it.
 */
export async function notifyTemplateRole(
  ctx: BotContext,
  guild: Guild,
  channel: SendableChannels,
  post: LfgPost,
  roleId: string,
  url: string,
) {
  const role = guild.roles.cache.get(roleId);
  const me = guild.members.me;
  if (!role || !me) return;
  if (!role.mentionable && !me.permissions.has(PermissionFlagsBits.MentionEveryone)) return;
  if (!(await claimRallyNotify(ctx.db, guild.id, post.templateId ?? "", post.id))) return;
  const w = postWording(post.wording);
  await channel
    .send({
      content: `<@&${role.id}> ${safeText(renderWording("New {group}", w))}: ${safeText(post.title)} ${url}`,
      allowedMentions: { roles: [role.id], users: [], parse: [] },
    })
    .catch((error: unknown) => ctx.logger.warn("Could not notify a Rally role", { error }));
}

const UUID = /^[0-9a-f-]{36}$/;

const goneGroup = () =>
  notice(`That group isn't open anymore. Post a new one with ${slash("lfg create")}.`, "alert");

function weeklyCloseReply(closed: LfgPost, stop: boolean) {
  if (!closed.repeatWeekly) return notice("Closed your group.", "intel");
  if (stop) return notice("Closed your group. It won't be posted again.", "intel");
  return cardReply({
    tone: "intel",
    title: "Closed your group",
    blocks: [{ text: "It posts again next week. Stop the series if it shouldn't come back." }],
    actions: [
      new ButtonBuilder()
        .setCustomId(`${RALLY_PREFIX}:stoprepeat:${closed.id}`)
        .setLabel("Stop repeating")
        .setStyle(ButtonStyle.Secondary),
    ],
    module: "rally",
  });
}

export const rallyButtons: ButtonHandler = {
  prefix: RALLY_PREFIX,
  async execute(interaction, ctx) {
    const [, action, postId, index] = interaction.customId.split(":");
    if (!postId || !UUID.test(postId)) return;

    if (action === "stoprepeat") {
      await interaction.deferReply(ephemeral);
      const post = await getLfgPost(ctx.db, interaction.guild.id, postId);
      if (!post) {
        await interaction.editReply(goneGroup());
        return;
      }
      const canModerate = interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages);
      if (interaction.user.id !== post.hostId && !canModerate) {
        await interaction.editReply(
          notice("Only the host or a moderator can stop this series.", "alert"),
        );
        return;
      }
      await markLfgRepeated(ctx.db, post.id);
      await interaction.editReply(notice("Stopped repeating. Next week won't be posted.", "go"));
      return;
    }

    if (action === "manage" || action === "lock" || action === "ping")
      return hostButton(interaction, ctx, action, postId);

    await interaction.deferUpdate();
    const post = await getLfgPost(ctx.db, interaction.guild.id, postId);
    if (!post) {
      await interaction.followUp(goneGroup());
      return;
    }
    const userId = interaction.user.id;
    const membersNow = () => listActiveMembers(ctx.db, post.id);

    if (action === "close") {
      const canModerate = interaction.memberPermissions.has(PermissionFlagsBits.ManageMessages);
      if (userId !== post.hostId && !canModerate) {
        await interaction.editReply(
          cardEdit(interaction.message, lfgCard(post, await membersNow())),
        );
        await interaction.followUp(
          notice("Only the host or a moderator can close this group.", "alert"),
        );
        return;
      }
      const closed = await closeLfg(ctx.db, post.id);
      await interaction.editReply(
        cardEdit(
          interaction.message,
          lfgCard(closed ?? post, await listActiveMembers(ctx.db, post.id)),
        ),
      );
      if ((closed ?? post).repeatWeekly)
        await interaction.followUp(weeklyCloseReply(closed ?? post, false));
      return;
    }

    if (action === "leave") {
      const result = await leaveLfg(ctx.db, post.id, userId);
      if (!result.ok) {
        const msg =
          result.reason === "not_member" ? "You're not in this group." : "This group is closed.";
        await interaction.editReply(
          cardEdit(interaction.message, lfgCard(post, await membersNow())),
        );
        await interaction.followUp(notice(msg, "intel"));
        return;
      }
      await interaction.editReply(
        cardEdit(interaction.message, lfgCard(result.post, result.members)),
      );
      await syncVoiceAccess(interaction.guild, result.post, userId, false);
      return;
    }

    if (action === "join") {
      const group = post.slots[Number(index)];
      if (!group) {
        await interaction.editReply(
          cardEdit(interaction.message, lfgCard(post, await membersNow())),
        );
        return;
      }
      const result = await joinLfg(ctx.db, post.id, userId, group.name);
      if (!result.ok) {
        const msg = {
          not_found: `That group isn't open anymore. Post a new one with ${slash("lfg create")}.`,
          closed: "This group is closed.",
          already: "You're already in this group.",
          full: renderWording("{Group}'s full.", postWording(post.wording)),
          slot_full: `${group.name || "That role"} is full. Pick another role.`,
          no_such_slot: "That role doesn't exist anymore.",
          locked: "The host locked this group: nobody new can join.",
        }[result.reason];
        await interaction.editReply(
          cardEdit(interaction.message, lfgCard(post, await membersNow())),
        );
        await interaction.followUp(notice(msg, "intel"));
        return;
      }
      await interaction.editReply(
        cardEdit(interaction.message, lfgCard(result.post, result.members)),
      );
      await syncVoiceAccess(interaction.guild, result.post, userId, true);
      if (result.becameFull)
        await announceFullSquad(ctx, interaction.guild, result.post, result.members);
    }
  },
};
