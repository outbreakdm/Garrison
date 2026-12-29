import {
  buildWeeklySummary,
  getWatchSettings,
  listWeeklySummariesDue,
  markWeeklySummarySent,
  weeklySummaryData,
} from "@garrison/db";
import type { Client } from "discord.js";
import type { BotContext } from "../../commands/types.js";
import { type Card, cardMessage } from "../../lib/card.js";

/** The weekly card, in the same Components V2 shape as the rest of Garrison's posts. */
export function weeklySummaryCard(
  copy: ReturnType<typeof buildWeeklySummary>,
  insightsUrl: string,
): Card {
  return {
    tone: "intel",
    title: copy.title,
    status: copy.status,
    lead: copy.lead,
    facts: copy.facts,
    blocks: [
      { text: copy.body },
      ...(copy.teaser ? [{ text: copy.teaser }] : []),
      { text: `[Open Insights](${insightsUrl})` },
    ],
    module: "ledger",
  };
}

/**
 * Once a week, post each opted-in server's summary to the Watch log channel, or DM the
 * owner when no log channel is set. The minute sweep calls this; a server is due when
 * it has never been sent or the last send is at least seven days old.
 */
export async function sweepWeeklySummaries(
  ctx: BotContext,
  client: Client<true>,
  now = new Date(),
) {
  const due = await listWeeklySummariesDue(ctx.db, now);
  for (const row of due) {
    const guild = client.guilds.cache.get(row.guildId);
    if (!guild) continue;
    try {
      const data = await weeklySummaryData(ctx.db, guild.id, guild.name, now);
      const insightsUrl = `${(ctx.appUrl ?? "").replace(/\/$/, "")}/servers/${guild.id}/insights`;
      const copy = buildWeeklySummary({ ...data, insightsUrl });
      const payload = cardMessage(weeklySummaryCard(copy, insightsUrl));
      const watch = await getWatchSettings(ctx.db, guild.id);
      const channel = watch.logChannelId ? guild.channels.cache.get(watch.logChannelId) : null;
      let sent = false;
      if (channel?.isSendable()) {
        sent = Boolean(await channel.send(payload).catch(() => null));
      }
      if (!sent) {
        const owner = await guild.fetchOwner().catch(() => null);
        sent = Boolean(await owner?.send(payload).catch(() => null));
      }
      if (sent) await markWeeklySummarySent(ctx.db, guild.id, now);
    } catch (error) {
      ctx.logger.warn("Weekly summary failed", { guildId: row.guildId, error });
    }
  }
}
