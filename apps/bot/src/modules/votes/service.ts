import {
  adjustBalance,
  dueVoteReminders,
  getVoter,
  grantVoteSupplies,
  latestVotes,
  markVoteHandled,
  markVotesReminded,
  money,
  pendingVotes,
  VOTE_SITES,
  VOTE_SUPPLIES,
  VOTE_SUPPLIES_PER_MONTH,
  type Voter,
  type VoteSite,
  voteGuild,
  voteLinks,
  voteSuppliesThisMonth,
  voteTooOld,
} from "@garrison/db";
import { ButtonBuilder, ButtonStyle, type Client } from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { type Card, cardMessage, ts } from "../../lib/card.js";
import { slash } from "../../lib/slash.js";
import { safeText } from "../../lib/text.js";
import { economyOf } from "../economy/service.js";

/**
 * Votes for Garrison on bot lists (packages/db/src/votes.ts). The dashboard records each vote
 * from the list's webhook; this sweep pays the server's vote reward (Economy, "Coins for a
 * vote") and DMs voters who asked when they can vote again. It also tells each list how many
 * servers Garrison is in. A list shows in /vote only once its token is set.
 */

export interface VoteKeys {
  topgg: string | null;
  dbl: string | null;
  dblSlug: string | null;
}

let keys: VoteKeys = { topgg: null, dbl: null, dblSlug: null };

export function configureVotes(next: VoteKeys) {
  keys = next;
}

export const votingOpen = () => !!(keys.topgg || keys.dbl);

export function linksFor(appId: string, guildId: string | null, only?: VoteSite) {
  return voteLinks({
    appId,
    guildId,
    topgg: !!keys.topgg && (!only || only === "topgg"),
    dbl: !!keys.dbl && (!only || only === "dbl"),
    dblSlug: keys.dblSlug,
  });
}

export const VOTE_PREFIX = "vote:";
export const remindId = (on: boolean) => `${VOTE_PREFIX}remind:${on ? "on" : "off"}`;

function linkButtons(links: { site: VoteSite; url: string }[]) {
  return links.map(({ site, url }) =>
    new ButtonBuilder()
      .setStyle(ButtonStyle.Link)
      .setLabel(`Vote on ${VOTE_SITES[site].name}`)
      .setURL(url),
  );
}

/** The /vote card: where to vote, when each list opens again, the reward here, reminders. */
export async function voteCard(
  ctx: BotContext,
  appId: string,
  userId: string,
  guildId: string | null,
  voter: Voter | null,
): Promise<Card> {
  const links = linksFor(appId, guildId);
  const latest = await latestVotes(ctx.db, userId);
  const now = Date.now();
  const lines = links.map(({ site }) => {
    const last = latest[site];
    return last && last.expiresAt.getTime() > now
      ? `**${VOTE_SITES[site].name}**: thanks for voting. Next vote ${ts(last.expiresAt)}.`
      : `**${VOTE_SITES[site].name}**: you can vote now.`;
  });
  const blocks: Card["blocks"] = [
    {
      text: "Votes help other servers find Garrison. Nothing in Garrison needs one: they're a thank-you, not a toll.",
    },
    { text: lines.join("\n") },
  ];
  if (guildId) {
    const [economy, given] = await Promise.all([
      economyOf(ctx, guildId),
      voteSuppliesThisMonth(ctx.db, guildId),
    ]);
    const { on, amount } = economy.earn.vote;
    const coins = economy.enabled && on && amount > 0;
    const supplies = given < VOTE_SUPPLIES_PER_MONTH;
    const gives = [
      coins ? `**${money(economy.currency, amount)}** for you (twice on Top.gg weekends)` : null,
      supplies
        ? `**${VOTE_SUPPLIES} AI assistant supplies** for this server (${VOTE_SUPPLIES_PER_MONTH - given} of ${VOTE_SUPPLIES_PER_MONTH} left this month)`
        : null,
    ].filter(Boolean);
    if (gives.length)
      blocks.push({
        text: `Each vote gives ${gives.join(" and ")}, within a minute.${keys.dbl ? ` A discordbotlist.com vote counts here if you vote within 2 hours of opening ${slash("vote")}.` : ""}`,
      });
  }
  blocks.push({
    text: voter?.remind
      ? "Reminders are **on**: Garrison DMs you when you can vote again."
      : "Want a nudge? Garrison can DM you when you can vote again. Only if you turn it on.",
  });
  return {
    tone: "volt",
    title: "Vote for Garrison",
    blocks,
    actions: [
      ...linkButtons(links),
      new ButtonBuilder()
        .setCustomId(remindId(!voter?.remind))
        .setLabel(voter?.remind ? "Stop reminders" : "Remind me")
        .setStyle(voter?.remind ? ButtonStyle.Secondary : ButtonStyle.Primary),
    ],
  };
}

const STATS_EVERY_MS = 30 * 60_000;
let lastStats = 0;

/** Tell each list how many servers Garrison is in (every 30 minutes). Never throws. */
async function postServerCount(ctx: BotContext, client: Client<true>, now: number) {
  if (now - lastStats < STATS_EVERY_MS) return;
  lastStats = now;
  const count = client.guilds.cache.size;
  const posts: [string, string, string, object][] = [];
  if (keys.topgg)
    posts.push([
      "Top.gg",
      `https://top.gg/api/bots/${client.user.id}/stats`,
      keys.topgg,
      { server_count: count },
    ]);
  if (keys.dbl)
    posts.push([
      "discordbotlist.com",
      `https://discordbotlist.com/api/v1/bots/${client.user.id}/stats`,
      keys.dbl,
      { guilds: count },
    ]);
  for (const [name, url, token, body] of posts) {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: token, "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10_000),
    }).catch((error: unknown) => {
      ctx.logger.warn("Server count post failed", { site: name, error });
      return null;
    });
    if (res && !res.ok)
      ctx.logger.warn("Server count post refused", { site: name, status: res.status });
  }
}

async function dm(client: Client, userId: string, card: Card) {
  const user = await client.users.fetch(userId).catch(() => null);
  if (!user || user.bot) return;
  await user.send({ ...cardMessage(card), allowedMentions: { parse: [] } }).catch(() => null);
}

/**
 * Reward waiting votes in the server each counts for: the member's coins (if the server's
 * economy pays for votes) and the server's AI assistant supplies (10, up to 100 a month; the
 * database keeps count). A vote is claimed before anything is given, so it's given once.
 */
async function payVotes(ctx: BotContext, client: Client<true>) {
  for (const { vote, voter } of await pendingVotes(ctx.db)) {
    const site = VOTE_SITES[vote.site as VoteSite]?.name ?? vote.site;
    const guildId = voteTooOld(vote) ? null : voteGuild(vote, voter);
    const guild = guildId ? client.guilds.cache.get(guildId) : undefined;
    // Only members count: a vote can't send coins or supplies to a server they aren't in.
    const member = guild ? await guild.members.fetch(vote.userId).catch(() => null) : null;
    if (!guild || !member) {
      await markVoteHandled(ctx.db, vote.id, null);
      continue;
    }
    const economy = await economyOf(ctx, guild.id);
    const rule = economy.earn.vote;
    const amount = economy.enabled && rule.on && rule.amount > 0 ? rule.amount * vote.weight : 0;
    if (!(await markVoteHandled(ctx.db, vote.id, { guildId: guild.id, amount }))) continue;
    const paid = amount
      ? await adjustBalance(ctx.db, {
          guildId: guild.id,
          userId: vote.userId,
          amount,
          source: "vote",
          reason: `Voted on ${site}${vote.weight > 1 ? " (weekend, twice)" : ""}`,
        }).catch((error: unknown) => {
          ctx.logger.error("Vote reward failed", { guildId: guild.id, voteId: vote.id, error });
          return null;
        })
      : null;
    const supplies = await grantVoteSupplies(ctx.db, vote.id, guild.id).catch((error: unknown) => {
      ctx.logger.error("Vote supplies failed", { guildId: guild.id, voteId: vote.id, error });
      return 0;
    });
    const gave = [
      paid?.ok
        ? `+${money(economy.currency, amount)} for you (you have ${money(economy.currency, paid.balance)})`
        : null,
      supplies ? `+${supplies} AI assistant supplies for the server` : null,
    ].filter(Boolean);
    if (gave.length && voter?.remind)
      await dm(client, vote.userId, {
        tone: "go",
        title: "Thanks for voting",
        lead: `${site} · ${safeText(guild.name)}`,
        blocks: [
          {
            text: `${gave.join(", and ")} in ${safeText(guild.name)}. Garrison will DM you when you can vote again.`,
          },
        ],
        actions: [
          new ButtonBuilder()
            .setCustomId(remindId(false))
            .setLabel("Stop reminders")
            .setStyle(ButtonStyle.Secondary),
        ],
      });
  }
}

/** DM members who asked, once their wait on a list is over. */
async function remindVoters(ctx: BotContext, client: Client<true>) {
  const due = await dueVoteReminders(ctx.db);
  if (!due.length) return;
  // Marked first: a DM that fails is not tried again every minute.
  await markVotesReminded(
    ctx.db,
    due.map((v) => v.id),
  );
  for (const vote of due) {
    const site = vote.site as VoteSite;
    if (!VOTE_SITES[site]) continue;
    const voter = await getVoter(ctx.db, vote.userId);
    if (!voter?.remind) continue;
    const links = linksFor(
      client.user.id,
      vote.rewardGuildId ?? vote.guildId ?? voter.guildId,
      site,
    );
    if (!links.length) continue;
    await dm(client, vote.userId, {
      tone: "volt",
      title: "You can vote again",
      blocks: [
        {
          text: `Your vote on ${VOTE_SITES[site].name} can be cast again. Thanks for helping other servers find Garrison.`,
        },
      ],
      actions: [
        ...linkButtons(links),
        new ButtonBuilder()
          .setCustomId(remindId(false))
          .setLabel("Stop reminders")
          .setStyle(ButtonStyle.Secondary),
      ],
    });
  }
}

/** The minute sweep's votes step. */
export async function sweepVotes(ctx: BotContext, client: Client<true>, now = Date.now()) {
  await payVotes(ctx, client);
  if (votingOpen()) await remindVoters(ctx, client);
  await postServerCount(ctx, client, now);
}
