import {
  holdTicket,
  rateTicket,
  recordTicketEvent,
  recordTicketMessage,
  resumeTicket,
  TICKET_LIMITS,
  type Ticket,
} from "@garrison/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  type ButtonInteraction,
  ButtonStyle,
  type Client,
  type Guild,
  type GuildMember,
  type GuildTextBasedChannel,
  ModalBuilder,
  type ModalSubmitInteraction,
  PermissionFlagsBits,
  TextInputBuilder,
  TextInputStyle,
  type Webhook,
} from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { type Card, cardMessage } from "../../lib/card.js";
import { safeText } from "../../lib/text.js";
import { isTicketStaff } from "./panel.js";
import { sendToMember, ticketConfig } from "./service.js";

/**
 * The ticket inbox's handling (2026-11-28): putting a ticket on hold, replying from the
 * dashboard as the staff member who wrote it, and asking the member to rate the help once
 * it closes. Everything is checked again here against Discord and what's saved now.
 */

type Outcome = { ok: boolean; message: string };
const fail = (message: string): Outcome => ({ ok: false, message });

// --- Hold ----------------------------------------------------------------------------

/**
 * Park an open ticket, or take it off hold. Staff only. Says so in the channel, quietly:
 * the member sees why nothing is moving.
 */
export async function setHold(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  ticket: Ticket,
  hold: boolean,
  reason: string | null,
): Promise<Outcome> {
  if (ticket.status !== "open") return fail(`Ticket #${ticket.number} is closed.`);
  if (!isTicketStaff(member, await ticketConfig(ctx, guild.id)))
    return fail("Only the server's ticket staff can put tickets on hold.");
  const why = reason?.trim().slice(0, TICKET_LIMITS.holdReason) || null;
  const row = hold
    ? await holdTicket(ctx.db, ticket.id, { byName: member.displayName, reason: why })
    : await resumeTicket(ctx.db, ticket.id);
  if (!row)
    return hold
      ? fail(`Ticket #${ticket.number} is closed.`)
      : fail(`Ticket #${ticket.number} isn't on hold.`);
  await recordTicketEvent(ctx.db, {
    ticketId: ticket.id,
    guildId: guild.id,
    text: hold
      ? `${member.displayName} put this ticket on hold${why ? `: ${why}` : "."}`
      : `${member.displayName} took this ticket off hold.`,
  });
  const channel = guild.channels.cache.get(ticket.channelId);
  if (channel?.isSendable())
    await channel
      .send({
        ...cardMessage({
          tone: hold ? "caution" : "intel",
          title: hold ? "On hold" : "Back in the queue",
          blocks: [
            {
              text: hold
                ? `${why ? `**Waiting on:** ${safeText(why)}\n` : ""}The staff will pick this up again. Writing here takes it off hold.`
                : "The staff are on it again.",
            },
          ],
          module: "parley",
          ref: `#${ticket.number}`,
        }),
        allowedMentions: { parse: [] },
      })
      .catch(() => null);
  return {
    ok: true,
    message: hold
      ? `Ticket #${ticket.number} is on hold.`
      : `Ticket #${ticket.number} is back in the queue.`,
  };
}

// --- Replies from the dashboard -------------------------------------------------------

const WEBHOOK_NAME = "Garrison tickets";
const hooks = new Map<string, Webhook>();

/** Garrison's own webhook in a ticket channel, made once and reused. Null without the permission. */
async function ticketWebhook(channel: GuildTextBasedChannel, me: GuildMember) {
  const cached = hooks.get(channel.id);
  if (cached) return cached;
  if (!("fetchWebhooks" in channel) || channel.isThread()) return null;
  if (!channel.permissionsFor(me)?.has(PermissionFlagsBits.ManageWebhooks)) return null;
  const found = (await channel.fetchWebhooks().catch(() => null))?.find(
    (w) => w.owner?.id === me.id && w.token,
  );
  const hook =
    found ??
    (await channel
      .createWebhook({ name: WEBHOOK_NAME, reason: "Replies to tickets from the dashboard" })
      .catch(() => null));
  if (hook) hooks.set(channel.id, hook);
  return hook ?? null;
}

/**
 * Post a reply written on the dashboard in the ticket's channel, under the staff member's
 * own name and avatar (a webhook Garrison owns), and record it in the transcript as theirs.
 * Without Manage Webhooks it's posted by Garrison with their name. A DM ticket's reply also
 * goes to the member's DMs, as staff replies there always do.
 */
export async function replyFromDashboard(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  ticket: Ticket,
  text: string,
): Promise<Outcome> {
  if (ticket.status !== "open") return fail(`Ticket #${ticket.number} is closed.`);
  if (!isTicketStaff(member, await ticketConfig(ctx, guild.id)))
    return fail("Only the server's ticket staff can reply. Give them a staff role under Setup.");
  const content = text.trim().slice(0, TICKET_LIMITS.reply);
  if (!content) return fail("Write the reply first.");
  const channel = guild.channels.cache.get(ticket.channelId);
  if (!channel?.isTextBased() || !channel.isSendable())
    return fail(`Ticket #${ticket.number}'s channel is gone.`);
  const me = guild.members.me ?? (await guild.members.fetchMe());
  const hook = await ticketWebhook(channel, me);
  // Mentions in a reply never ping: the member already sees the channel.
  const quiet = { parse: [] as never[] };
  const sent = hook
    ? await hook
        .send({
          content,
          username: member.displayName.slice(0, 80),
          avatarURL: member.displayAvatarURL({ size: 128 }),
          allowedMentions: quiet,
        })
        .catch(() => {
          hooks.delete(channel.id);
          return null;
        })
    : null;
  const posted =
    sent ??
    (await channel
      .send({
        content:
          `**${safeText(member.displayName)}** (staff, from the dashboard)\n${content}`.slice(
            0,
            2000,
          ),
        allowedMentions: quiet,
      })
      .catch(() => null));
  if (!posted) return fail("Garrison couldn't post in that ticket's channel.");
  if (ticket.viaDm) {
    const delivered = await sendToMember(
      guild.client,
      guild.name,
      ticket.openerId,
      member.displayName,
      content,
    );
    if (!delivered) await posted.react("⚠️").catch(() => null);
  }
  await recordTicketMessage(ctx.db, {
    ticketId: ticket.id,
    guildId: guild.id,
    discordMessageId: posted.id,
    authorId: member.id,
    authorName: member.displayName,
    staff: true,
    content,
    attachments: [],
    createdAt: posted.createdAt,
  });
  return { ok: true, message: `Replied in ticket #${ticket.number}.` };
}

// --- Ratings ---------------------------------------------------------------------------

/** Rating buttons live in DMs, so they're routed before the server-only handlers. */
export const RATING_PREFIX = "tr:";
const rateId = (ticketId: string, n: number) => `tr:r:${ticketId}:${n}`;
const commentId = (ticketId: string) => `tr:m:${ticketId}`;
const commentFormId = (ticketId: string) => `tr:c:${ticketId}`;
const UUID = "[0-9a-f-]{36}";

const stars = (n: number) => "★".repeat(n) + "☆".repeat(5 - n);

/**
 * When a ticket closes on a server that asks for ratings, DM the member five buttons. Only
 * for tickets staff wrote in: there's nothing to rate otherwise.
 */
export async function askForRating(client: Client, guild: Guild, ticket: Ticket) {
  if (ticket.staffMessages < 1) return;
  const user = await client.users.fetch(ticket.openerId).catch(() => null);
  if (!user || user.bot) return;
  const card: Card = {
    tone: "intel",
    title: "How did we do?",
    lead: `Ticket #${ticket.number} · ${safeText(ticket.topicLabel)} · ${safeText(guild.name)}`,
    blocks: [
      {
        text: "Your ticket was closed. How would you rate the help you got? 1 is poor, 5 is great. Only the server's staff see your answer.",
      },
    ],
    actions: [1, 2, 3, 4, 5].map((n) =>
      new ButtonBuilder()
        .setCustomId(rateId(ticket.id, n))
        .setLabel(`${n} ★`)
        .setStyle(n >= 4 ? ButtonStyle.Success : ButtonStyle.Secondary),
    ),
    module: "parley",
    ref: `#${ticket.number}`,
  };
  await user.send({ ...cardMessage(card), allowedMentions: { parse: [] } }).catch(() => null);
}

function thanks(ticket: Ticket, rating: number, comment: string | null): Card {
  return {
    tone: "go",
    title: "Thanks for rating",
    lead: `Ticket #${ticket.number} · ${safeText(ticket.topicLabel)}`,
    blocks: [
      {
        text: `You rated the help **${rating}/5** ${stars(rating)}.${comment ? `\n> ${safeText(comment).slice(0, 500)}` : ""}`,
      },
    ],
    actions: comment
      ? []
      : [
          new ButtonBuilder()
            .setCustomId(commentId(ticket.id))
            .setLabel("Add a comment")
            .setStyle(ButtonStyle.Secondary),
        ],
    module: "parley",
    ref: `#${ticket.number}`,
  };
}

const gone: Card = {
  tone: "caution",
  title: "This ticket can't be rated",
  blocks: [{ text: "It was removed or reopened, so it can't be rated now." }],
  module: "parley",
};

/** A rating button or the comment button, pressed in the member's DMs. */
export async function onRatingButton(ctx: BotContext, interaction: ButtonInteraction) {
  const rate = new RegExp(`^tr:r:(${UUID}):([1-5])$`).exec(interaction.customId);
  const comment = new RegExp(`^tr:m:(${UUID})$`).exec(interaction.customId);
  if (comment?.[1]) {
    await interaction.showModal(
      new ModalBuilder()
        .setCustomId(commentFormId(comment[1]))
        .setTitle("Add a comment")
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
              .setCustomId("comment")
              .setLabel("What went well, or what could be better?")
              .setStyle(TextInputStyle.Paragraph)
              .setMaxLength(TICKET_LIMITS.ratingComment)
              .setRequired(true),
          ),
        ),
    );
    return;
  }
  if (!rate?.[1] || !rate[2]) return;
  const rating = Number(rate[2]);
  const row = await rateTicket(ctx.db, {
    id: rate[1],
    openerId: interaction.user.id,
    rating,
  });
  if (!row) {
    await interaction.update(cardMessage(gone)).catch(() => null);
    return;
  }
  await recordTicketEvent(ctx.db, {
    ticketId: row.id,
    guildId: row.guildId,
    text: `${row.openerName} rated the help ${rating}/5.`,
  });
  await interaction.update(cardMessage(thanks(row, rating, row.ratingComment))).catch(() => null);
}

/** The comment form, sent from the member's DMs. */
export async function onRatingComment(ctx: BotContext, interaction: ModalSubmitInteraction) {
  const id = new RegExp(`^tr:c:(${UUID})$`).exec(interaction.customId)?.[1];
  if (!id) return;
  const comment = interaction.fields
    .getTextInputValue("comment")
    .trim()
    .slice(0, TICKET_LIMITS.ratingComment);
  const row = comment
    ? await rateTicket(ctx.db, { id, openerId: interaction.user.id, comment })
    : null;
  if (!row?.rating) {
    await interaction.reply({ ...cardMessage(gone) }).catch(() => null);
    return;
  }
  await recordTicketEvent(ctx.db, {
    ticketId: row.id,
    guildId: row.guildId,
    text: `${row.openerName} commented on their rating: ${comment}`,
  });
  // The form came from the thanks message's button: update that message in place.
  if (interaction.isFromMessage())
    await interaction.update(cardMessage(thanks(row, row.rating, comment))).catch(() => null);
  else await interaction.reply(cardMessage(thanks(row, row.rating, comment))).catch(() => null);
}
