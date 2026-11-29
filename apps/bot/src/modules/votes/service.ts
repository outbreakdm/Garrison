import {
  adjustBalance,
  dueVoteReminders,
  getVoter,
  latestVotes,
  markVoteHandled,
  markVotesReminded,
  money,
  pendingVotes,
  VOTE_SITES,
  type Voter,
  type VoteSite,
  voteGuild,
  voteLinks,
  voteTooOld,
} from "@garrison/db";
import { ButtonBuilder, ButtonStyle, type Client } from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { type Card, cardMessage, ts } from "../../lib/card.js";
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
    const economy = await economyOf(ctx, guildId);
    const { on, amount } = economy.earn.vote;
    if (economy.enabled && on && amount > 0)
      blocks.push({
        text: `Each vote pays you **${money(economy.currency, amount)}** in this server, within a minute. Top.gg pays twice on weekends.${keys.dbl ? " A discordbotlist.com vote counts here if you vote within 2 hours of opening /vote." : ""}`,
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

/** Pay waiting votes. A vote is claimed before it's paid, so it's never paid twice. */
async function payVotes(ctx: BotContext, client: Client<true>) {
  for (const { vote, voter } of await pendingVotes(ctx.db)) {
    const site = VOTE_SITES[vote.site as VoteSite]?.name ?? vote.site;
    const guildId = voteTooOld(vote) ? null : voteGuild(vote, voter);
    const guild = guildId ? client.guilds.cache.get(guildId) : undefined;
    const economy = guild ? await economyOf(ctx, guild.id) : null;
    const rule = economy?.earn.vote;
    const member =
      guild && economy?.enabled && rule?.on && rule.amount > 0
        ? await guild.members.fetch(vote.userId).catch(() => null)
        : null;
    if (!guild || !economy || !rule || !member) {
      await markVoteHandled(ctx.db, vote.id, null);
      continue;
    }
    const amount = rule.amount * vote.weight;
    if (!(await markVoteHandled(ctx.db, vote.id, { guildId: guild.id, amount }))) continue;
    const paid = await adjustBalance(ctx.db, {
      guildId: guild.id,
      userId: vote.userId,
      amount,
      source: "vote",
      reason: `Voted on ${site}${vote.weight > 1 ? " (weekend, twice)" : ""}`,
    }).catch((error: unknown) => {
      ctx.logger.error("Vote reward failed", { guildId: guild.id, voteId: vote.id, error });
      return null;
    });
    if (paid?.ok && voter?.remind)
      await dm(client, vote.userId, {
        tone: "go",
        title: "Thanks for voting",
        lead: `${site} · ${safeText(guild.name)}`,
        blocks: [
          {
            text: `+${money(economy.currency, amount)} in ${safeText(guild.name)}. You have ${money(economy.currency, paid.balance)}. Garrison will DM you when you can vote again.`,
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
