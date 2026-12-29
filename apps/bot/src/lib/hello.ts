import { brand } from "@garrison/brand";
import { SETUP_COPY, SETUP_STEPS } from "@garrison/db";
import {
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  type Guild,
  type GuildBasedChannel,
  PermissionFlagsBits,
} from "discord.js";
import { type Card, cardMessage } from "./card.js";
import { slash } from "./slash.js";

/**
 * Where Garrison says hello when it first joins: the server's system channel (where Discord
 * posts its own join messages) if Garrison can post there, else the first text channel it
 * can. Null when it can post nowhere; then it says nothing.
 */
export function helloChannel(guild: Guild) {
  const me = guild.members.me;
  if (!me) return null;
  const can = (c: GuildBasedChannel | null | undefined): c is GuildBasedChannel =>
    !!c &&
    c.type === ChannelType.GuildText &&
    !!c
      .permissionsFor(me)
      ?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.SendMessages]);
  if (can(guild.systemChannel)) return guild.systemChannel;
  return (
    [...guild.channels.cache.values()]
      .filter((c) => c.type === ChannelType.GuildText)
      .sort(
        (a, b) =>
          ("rawPosition" in a ? a.rawPosition : 0) - ("rawPosition" in b ? b.rawPosition : 0),
      )
      .find(can) ?? null
  );
}

/** A dashboard link on a step: the page that does it, or nothing without a dashboard. */
const stepButton = (label: string, url: string | null) =>
  url ? new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url) : undefined;

/**
 * The starting guide Garrison posts once when it joins. It mirrors the dashboard setup
 * card: the same five steps, in the same order, each with a button to the page that does
 * it. Open dashboard is the first action, so that's the obvious next step. Without a
 * dashboard URL the steps keep their words and lose their buttons.
 */
/** The welcome message's title, which /guide looks for to refresh an older one. */
export const HELLO_TITLE = "Thanks for adding Garrison";

export function helloCard(guildId: string, appUrl: string | undefined): Card {
  const base = appUrl ? `${appUrl.replace(/\/$/, "")}/servers/${guildId}` : null;
  const page = (path: string) => (base ? `${base}${path}` : null);
  const open = stepButton("Open dashboard", base);
  return {
    tone: "volt",
    title: HELLO_TITLE,
    status: `0 of ${SETUP_STEPS.length} done`,
    lead: "Open the dashboard to set it up",
    blocks: [
      {
        text: "Garrison keeps this server safe and gets a gaming community playing: looking-for-group, raid signups, moderation, and an AI that builds channels and roles. Everything a server needs to stay safe is free.",
      },
      "divider",
      { text: "**Start here, in this order**" },
      ...SETUP_STEPS.map((step, i) => {
        const copy = SETUP_COPY[step];
        const extra = step === "build" ? ` Or use ${slash("qm build")}.` : "";
        return {
          text: `**${i + 1}. ${copy.name}**\n${copy.hello}${extra}`,
          button: stepButton(copy.button, page(copy.path)),
        };
      }),
      "divider",
      {
        text: [
          "**Made for your community**",
          "- **Gaming clans:** looking-for-group posts, raid signups with rosters and lineups, linked game accounts",
          "- **Creators:** live stream alerts, giveaways, suggestions and a starboard",
          "- **Every server:** leveling with role rewards, an economy and shop, tickets, role menus, birthdays and trivia",
        ].join("\n"),
      },
      "divider",
      {
        text: [
          "**Try these now**",
          `Staff: ${slash("health")} checks Garrison's permissions · ${slash("security")} shows anti-raid settings`,
          `Everyone: ${slash("lfg create")} posts a group · ${slash("access")} shows what you can open on the dashboard`,
        ].join("\n"),
      },
    ],
    actions: [
      open,
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Support server")
        .setURL(brand.supportUrl),
    ].filter((b): b is ButtonBuilder => !!b),
  };
}

/** The first hello, once, when Garrison is added to a server. Not on a restart or a rejoin. */
export async function sayHello(guild: Guild, appUrl: string | undefined) {
  const channel = helloChannel(guild);
  if (!channel?.isSendable()) return false;
  await channel.send(cardMessage(helloCard(guild.id, appUrl)));
  return true;
}
