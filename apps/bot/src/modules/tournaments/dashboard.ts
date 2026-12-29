import {
  cancelScrim,
  cancelTournament,
  confirmMatch,
  countOpenTournaments,
  createTournament,
  getTournament,
  isTournamentFormat,
  isTournamentKind,
  listEntrants,
  listMatches,
  setTournamentMessage,
  startTournament,
  TOURNAMENT_LIMITS,
} from "@garrison/db";
import type { Guild, GuildMember } from "discord.js";
import { PermissionFlagsBits } from "discord.js";
import { z } from "zod";
import type { BotContext } from "../../commands/types.js";
import { cardEdit, cardMessage } from "../../lib/card.js";
import { bracketCard, signupCard } from "./card.js";

type Outcome = { ok: boolean; message: string };
const snowflake = z.string().regex(/^\d{17,20}$/);
const uuid = z.string().uuid();

const create = z.object({
  channelId: snowflake,
  title: z.string().trim().min(1).max(80),
  kind: z.enum(["players", "teams"]),
  format: z.enum(["single_elim", "round_robin"]),
});

export async function doTournamentCreate(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
): Promise<Outcome> {
  const p = create.safeParse(raw);
  if (!p.success || !isTournamentKind(p.data.kind) || !isTournamentFormat(p.data.format))
    return { ok: false, message: "That request wasn't valid." };
  if ((await countOpenTournaments(ctx.db, guild.id)) >= TOURNAMENT_LIMITS.openPerGuild)
    return {
      ok: false,
      message: `This server already has ${TOURNAMENT_LIMITS.openPerGuild} open tournaments.`,
    };
  const channel = guild.channels.cache.get(p.data.channelId);
  if (!channel?.isSendable() || !channel.isTextBased())
    return { ok: false, message: "That channel isn't a text channel I can post in." };
  const needed = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages];
  if (!channel.permissionsFor(member)?.has(needed))
    return { ok: false, message: "You can't post in that channel, so Garrison won't either." };
  const event = await createTournament(ctx.db, {
    guildId: guild.id,
    channelId: channel.id,
    hostId: member.id,
    title: p.data.title,
    kind: p.data.kind,
    format: p.data.format,
  });
  if (!event) return { ok: false, message: "Give the tournament a name." };
  const posted = await channel.send(cardMessage(signupCard(event, [])));
  await setTournamentMessage(ctx.db, event.id, posted.id);
  return { ok: true, message: `Opened sign-ups for ${event.title}.` };
}

export async function doTournamentStart(
  ctx: BotContext,
  guild: Guild,
  raw: unknown,
): Promise<Outcome> {
  const p = z.object({ id: uuid }).safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const started = await startTournament(ctx.db, guild.id, p.data.id);
  if (!started.ok)
    return {
      ok: false,
      message:
        started.reason === "few"
          ? "Need at least 2 sign-ups to start."
          : "That tournament can't start.",
    };
  await refresh(ctx, guild, started.event.id);
  return { ok: true, message: `Drew the bracket for ${started.event.title}.` };
}

export async function doTournamentConfirm(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
): Promise<Outcome> {
  const p = z.object({ matchId: uuid, winnerId: uuid }).safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const confirmed = await confirmMatch(
    ctx.db,
    guild.id,
    p.data.matchId,
    member.id,
    p.data.winnerId,
  );
  if (!confirmed.ok) return { ok: false, message: "That match can't be confirmed." };
  await refresh(ctx, guild, confirmed.event.id);
  return { ok: true, message: "Confirmed the match. The bracket is updated." };
}

export async function doTournamentCancel(
  ctx: BotContext,
  guild: Guild,
  raw: unknown,
): Promise<Outcome> {
  const p = z.object({ id: uuid }).safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const cancelled = await cancelTournament(ctx.db, guild.id, p.data.id);
  if (!cancelled) return { ok: false, message: "That tournament is already over." };
  await refresh(ctx, guild, cancelled.id);
  return { ok: true, message: `Canceled ${cancelled.title}.` };
}

export async function doScrimCancel(ctx: BotContext, guild: Guild, raw: unknown): Promise<Outcome> {
  const p = z.object({ id: uuid }).safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const cancelled = await cancelScrim(ctx.db, guild.id, p.data.id);
  return cancelled
    ? { ok: true, message: "Canceled the scrim." }
    : { ok: false, message: "That scrim is already closed." };
}

async function refresh(ctx: BotContext, guild: Guild, eventId: string) {
  const event = await getTournament(ctx.db, guild.id, eventId);
  if (!event?.messageId) return;
  const channel = guild.channels.cache.get(event.channelId);
  if (!channel?.isTextBased()) return;
  const message = await channel.messages.fetch(event.messageId).catch(() => null);
  if (!message) return;
  const [entrants, matches] = await Promise.all([
    listEntrants(ctx.db, event.id),
    listMatches(ctx.db, event.id),
  ]);
  const card =
    event.status === "signup" ? signupCard(event, entrants) : bracketCard(event, entrants, matches);
  await message.edit(cardEdit(message, card)).catch(() => {});
}
