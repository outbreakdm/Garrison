import { getVoter, touchVoter } from "@garrison/db";
import type { ButtonInteraction } from "discord.js";
import { ephemeral, guildCommand } from "../../commands/builders.js";
import type { BotContext, Command } from "../../commands/types.js";
import { cardMessage, notice } from "../../lib/card.js";
import { slash } from "../../lib/slash.js";
import { VOTE_PREFIX, voteCard, votingOpen } from "./service.js";

/** One /vote or reminder press per member every 3 seconds. */
const lastUse = new Map<string, number>();
function tooFast(userId: string) {
  const now = Date.now();
  if (now - (lastUse.get(userId) ?? 0) < 3000) return true;
  lastUse.set(userId, now);
  if (lastUse.size > 20_000) lastUse.clear();
  return false;
}
const SLOW = notice("One at a time. Try again in a few seconds.", "caution");
const NOT_YET = "Voting for Garrison opens once it's listed on Top.gg. Check back soon.";

export const vote: Command = {
  data: guildCommand(
    "vote",
    "Vote for Garrison on bot lists, and see this server's reward.",
    null,
  ).toJSON(),
  async execute(interaction, ctx) {
    if (tooFast(interaction.user.id)) return void (await interaction.reply(SLOW));
    if (!votingOpen()) return void (await interaction.reply(notice(NOT_YET, "intel")));
    await interaction.deferReply(ephemeral);
    // Remember the server: a vote from a list that can't name the server counts here.
    const voter = await touchVoter(ctx.db, interaction.user.id, { guildId: interaction.guildId });
    await interaction.editReply(
      cardMessage(
        await voteCard(
          ctx,
          interaction.applicationId,
          interaction.user.id,
          interaction.guildId,
          voter,
        ),
      ),
    );
  },
};

/**
 * Remind me / Stop reminders, from /vote (in a server) or from a reminder DM. Routed before the
 * server check in interactions.ts, since DMs have no server.
 */
export async function onVoteButton(ctx: BotContext, interaction: ButtonInteraction) {
  if (tooFast(interaction.user.id)) return void (await interaction.reply(SLOW));
  const on = interaction.customId === `${VOTE_PREFIX}remind:on`;
  if (on && !votingOpen()) return void (await interaction.reply(notice(NOT_YET, "intel")));
  // From /vote: redraw the card. From a DM: say so.
  if (interaction.inGuild()) {
    await interaction.deferUpdate();
    await touchVoter(ctx.db, interaction.user.id, { remind: on });
    const voter = await getVoter(ctx.db, interaction.user.id);
    await interaction.editReply(
      cardMessage(
        await voteCard(
          ctx,
          interaction.applicationId,
          interaction.user.id,
          interaction.guildId,
          voter,
        ),
      ),
    );
    return;
  }
  await touchVoter(ctx.db, interaction.user.id, { remind: on });
  await interaction.reply(
    notice(
      on
        ? "Reminders are on. Garrison will DM you when you can vote again."
        : `Reminders are off. Garrison won't DM you about voting. Turn them back on in ${slash("vote")}.`,
      on ? "go" : "intel",
    ),
  );
}
