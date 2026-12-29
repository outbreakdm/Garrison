import { brand, installRedirectUri, inviteUrl } from "@garrison/brand";
import { newRefCode, pausedText } from "@garrison/db";
import type { Interaction } from "discord.js";
import {
  buttons,
  commandsByName,
  contextCommandsByName,
  modals,
  selects,
} from "./commands/index.js";
import type { BotContext } from "./commands/types.js";
import { notice } from "./lib/card.js";
import { onRatingButton, onRatingComment, RATING_PREFIX } from "./modules/tickets/inbox.js";
import { onModmailPick } from "./modules/tickets/modmail.js";
import { onVoteButton } from "./modules/votes/command.js";
import { VOTE_PREFIX } from "./modules/votes/service.js";

// Angle brackets stop Discord unfurling the invite into a large card. The reference finds this
// exact error in the staff error log (/staff/errors).
export const failureText = (ref: string) =>
  `Something went wrong on Garrison's side. Try again in a moment.\n-# Keeps happening? Tell us in the support server with reference \`${ref}\`: <${brand.supportUrl}>`;

export async function handleInteraction(interaction: Interaction, ctx: BotContext) {
  if (interaction.isAutocomplete()) {
    if (!interaction.inCachedGuild()) return;
    const command = commandsByName.get(interaction.commandName);
    // Suggestions are best effort: an error just means no suggestions.
    await command
      ?.autocomplete?.(interaction, ctx)
      .catch((error: unknown) =>
        ctx.logger.debug("Autocomplete failed", { command: interaction.commandName, error }),
      );
    return;
  }
  if (
    !interaction.isChatInputCommand() &&
    !interaction.isMessageContextMenuCommand() &&
    !interaction.isUserContextMenuCommand() &&
    !interaction.isButton() &&
    !interaction.isStringSelectMenu() &&
    !interaction.isModalSubmit()
  )
    return;

  // Someone Garrison staff blocked (/staff/controls): a short refusal, nothing else.
  if (ctx.controls?.userBlocked(interaction.user.id)) {
    await interaction.reply(notice("You can't use Garrison.", "alert")).catch(() => {});
    return;
  }
  // An area staff paused, for every server or this one: say so instead of running it.
  const paused = ctx.controls?.paused(
    interaction.guildId,
    interaction.isChatInputCommand() ||
      interaction.isMessageContextMenuCommand() ||
      interaction.isUserContextMenuCommand()
      ? { command: interaction.commandName }
      : { customId: interaction.customId },
  );
  if (paused) {
    await interaction.reply(notice(pausedText(paused), "caution")).catch(() => {});
    return;
  }

  // Modmail's server picker is the one button that lives in DMs.
  if (interaction.isButton() && interaction.customId.startsWith("mm:")) {
    await onModmailPick(ctx, interaction).catch((error: unknown) =>
      ctx.logger.error("Modmail failed", { error }),
    );
    return;
  }
  // And the vote reminder buttons (in /vote, and in reminder DMs).
  if (interaction.isButton() && interaction.customId.startsWith(VOTE_PREFIX)) {
    await onVoteButton(ctx, interaction).catch((error: unknown) =>
      ctx.logger.error("Vote reminders failed", { error }),
    );
    return;
  }
  // So are a closed ticket's rating buttons and the comment form they open.
  if (
    (interaction.isButton() || interaction.isModalSubmit()) &&
    interaction.customId.startsWith(RATING_PREFIX)
  ) {
    await (interaction.isButton()
      ? onRatingButton(ctx, interaction)
      : onRatingComment(ctx, interaction)
    ).catch((error: unknown) => ctx.logger.error("Ticket rating failed", { error }));
    return;
  }

  if (!interaction.inCachedGuild()) {
    if (interaction.isRepliable()) {
      // In a server Garrison isn't in (the app was added to someone's account, not the server),
      // say how to add it; in DMs, that commands work in a server.
      const content = interaction.guildId
        ? `Garrison isn't in this server yet, so its commands can't work here. Someone with Manage Server can add it: <${inviteUrl(interaction.applicationId, interaction.guildId, installRedirectUri(ctx.appUrl, process.env.DISCORD_INSTALL_REDIRECT))}>`
        : "Garrison commands work inside a server.";
      await interaction.reply(notice(content, "intel"));
    }
    return;
  }

  // Response time: from Discord's creation timestamp to Garrison's first reply.
  if (ctx.metrics) instrumentFirstResponse(interaction, ctx);

  try {
    if (interaction.isChatInputCommand()) {
      const command = commandsByName.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction, ctx);
      return;
    }
    if (interaction.isMessageContextMenuCommand() || interaction.isUserContextMenuCommand()) {
      const command = contextCommandsByName.get(interaction.commandName);
      if (!command) return;
      await command.execute(interaction, ctx);
      return;
    }
    if (interaction.isModalSubmit()) {
      const modal = modals.find((m) => interaction.customId.startsWith(`${m.prefix}:`));
      if (modal) await modal.execute(interaction, ctx);
      return;
    }
    if (interaction.isStringSelectMenu()) {
      const select = selects.find((s) => interaction.customId.startsWith(`${s.prefix}:`));
      if (select) await select.execute(interaction, ctx);
      return;
    }
    const handler = buttons.find((b) => interaction.customId.startsWith(`${b.prefix}:`));
    if (handler) await handler.execute(interaction, ctx);
  } catch (error) {
    const ref = newRefCode();
    ctx.logger.error("Interaction failed", {
      ref,
      guildId: interaction.guildId,
      userId: interaction.user.id,
      kind: interactionKind(interaction),
      error,
    });
    try {
      if (interaction.deferred || interaction.replied) {
        await interaction.followUp(notice(failureText(ref), "alert"));
      } else {
        await interaction.reply(notice(failureText(ref), "alert"));
      }
    } catch {
      // The interaction token may have expired; nothing more we can do.
    }
  }
}

/**
 * What was used, without anything a member typed: `/ticket close`, or a component's prefix
 * (`gw:join:42` is `button gw`), so the same problem groups together in the error log.
 */
export function interactionKind(interaction: Interaction): string {
  if (interaction.isChatInputCommand()) {
    const group = interaction.options.getSubcommandGroup(false);
    const sub = interaction.options.getSubcommand(false);
    return [`/${interaction.commandName}`, group, sub].filter(Boolean).join(" ");
  }
  if (interaction.isMessageContextMenuCommand() || interaction.isUserContextMenuCommand())
    return interaction.commandName;
  if (interaction.isButton()) return `button ${interaction.customId.split(":")[0]}`;
  if (interaction.isModalSubmit()) return `form ${interaction.customId.split(":")[0]}`;
  if (interaction.isStringSelectMenu()) return `menu ${interaction.customId.split(":")[0]}`;
  return `interaction ${interaction.type}`;
}

const FIRST_RESPONSE = ["reply", "deferReply", "update", "deferUpdate", "showModal"] as const;

function instrumentFirstResponse(interaction: Interaction, ctx: BotContext) {
  let recorded = false;
  const target = interaction as unknown as Record<string, unknown>;
  for (const name of FIRST_RESPONSE) {
    const original = target[name];
    if (typeof original !== "function") continue;
    target[name] = async (...args: unknown[]) => {
      const result = await (original as (...a: unknown[]) => Promise<unknown>).apply(
        interaction,
        args,
      );
      if (!recorded) {
        recorded = true;
        ctx.metrics?.response(interaction.guildId, Date.now() - interaction.createdTimestamp);
      }
      return result;
    };
  }
}
