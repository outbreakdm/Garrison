import { linkProviders } from "@garrison/brand";
import {
  getSharedLinks,
  groupLinks,
  isRunescapeGame,
  type LinkedAccount,
  listLinks,
  lookUpRunescape,
  type RunescapeGame,
  removeLink,
  removeProviderLinks,
  setRosterShare,
  upsertLink,
} from "@garrison/db";
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ModalBuilder,
  StringSelectMenuBuilder,
  TextInputBuilder,
  TextInputStyle,
} from "discord.js";
import { guildCommand } from "../../commands/builders.js";
import type {
  BotContext,
  ButtonHandler,
  Command,
  ModalHandler,
  SelectHandler,
} from "../../commands/types.js";
import { type Card, cardMessage, cardReply, notice } from "../../lib/card.js";
import { ensureGuild } from "../../lib/guild-registry.js";
import { safeText } from "../../lib/text.js";
import { describeGroup, groupName } from "./format.js";
import { syncStatRolesFor } from "./stat-roles.js";

/**
 * /link: one private panel for a member's game accounts. It lists what they've linked, shows or
 * hides it in this server, adds a RuneScape name, removes one, and sends them to the website for
 * the accounts that need a sign-in (Discord Connections, Battle.net).
 */

export const LINK_PREFIX = "links";
const MENU_MAX = 25;

/** One hiscores lookup per person every 10 s. */
const lastLookup = new Map<string, number>();
function tooSoon(userId: string, now = Date.now()) {
  if (now - (lastLookup.get(userId) ?? 0) < 10_000) return true;
  lastLookup.set(userId, now);
  if (lastLookup.size > 50_000) lastLookup.clear();
  return false;
}

export function linkCard(
  links: LinkedAccount[],
  shown: boolean,
  opts: { appUrl?: string; note?: string } = {},
): Card {
  const groups = groupLinks(links);
  const button = (id: string, label: string, style = ButtonStyle.Secondary) =>
    new ButtonBuilder().setCustomId(`${LINK_PREFIX}:${id}`).setLabel(label).setStyle(style);
  const actions = [
    ...(links.length
      ? [
          shown
            ? button("hide", "Hide from this server")
            : button("show", "Show in this server", ButtonStyle.Primary),
        ]
      : []),
    button("add:osrs", "Add Old School RuneScape"),
    button("add:rs3", "Add RuneScape"),
  ];
  const site = opts.appUrl && /^https?:\/\//.test(opts.appUrl) ? opts.appUrl : null;
  if (site)
    actions.push(
      new ButtonBuilder()
        .setStyle(ButtonStyle.Link)
        .setLabel("Add Steam, WoW, Riot and more")
        .setURL(`${site.replace(/\/$/, "")}/account?tab=accounts`),
    );
  const card: Card = {
    tone: links.length && shown ? "go" : "intel",
    title: "Your game accounts",
    status: links.length ? (shown ? "Shown in this server" : "Hidden from this server") : undefined,
    lead: links.length ? undefined : "Nothing linked yet. Add one below.",
    blocks: [
      ...(opts.note ? [{ text: opts.note }] : []),
      ...(groups.length ? [{ text: groups.map((g) => `- ${describeGroup(g)}`).join("\n") }] : []),
    ],
    actions,
    module: "barracks",
  };
  if (groups.length)
    card.menu = new StringSelectMenuBuilder()
      .setCustomId(`${LINK_PREFIX}:remove`)
      .setPlaceholder("Remove an account…")
      .addOptions(
        groups.slice(0, MENU_MAX).map((g) => ({
          label: (g.wow ? groupName(g) : g.links[0].displayName).slice(0, 100) || "Account",
          description: (g.wow
            ? `All ${g.links.length} characters`
            : (linkProviders[g.provider as keyof typeof linkProviders]?.label ?? g.provider)
          ).slice(0, 100),
          value: g.key,
        })),
      );
  return card;
}

async function currentCard(ctx: BotContext, guildId: string, userId: string, note?: string) {
  const [links, shared] = await Promise.all([
    listLinks(ctx.db, userId),
    getSharedLinks(ctx.db, guildId, userId),
  ]);
  return linkCard(links, shared.length > 0, { appUrl: ctx.appUrl ?? process.env.APP_URL, note });
}

export const link: Command = {
  data: guildCommand(
    "link",
    "Your game accounts: add, remove, and choose if this server sees them.",
    null,
  ).toJSON(),
  async execute(interaction, ctx) {
    await ensureGuild(ctx, interaction.guild);
    await interaction.reply(
      cardReply(await currentCard(ctx, interaction.guild.id, interaction.user.id)),
    );
  },
};

export const linkButtons: ButtonHandler = {
  prefix: LINK_PREFIX,
  async execute(interaction, ctx) {
    const [, op, game] = interaction.customId.split(":");
    const { guild, user } = interaction;
    if (op === "add" && isRunescapeGame(game)) {
      await interaction.showModal(
        new ModalBuilder()
          .setCustomId(`${LINK_PREFIX}:add:${game}`)
          .setTitle(game === "osrs" ? "Old School RuneScape" : "RuneScape")
          .addComponents(
            new ActionRowBuilder<TextInputBuilder>().addComponents(
              new TextInputBuilder()
                .setCustomId("name")
                .setLabel("Your RuneScape name")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(12)
                .setRequired(true),
            ),
          ),
      );
      return;
    }
    if (op !== "show" && op !== "hide") return;
    await interaction.deferUpdate();
    await setRosterShare(ctx.db, guild.id, user.id, user.username, op === "show");
    await interaction.editReply(cardMessage(await currentCard(ctx, guild.id, user.id)));
    await syncStatRolesFor(ctx, guild, user.id);
  },
};

const PROBLEMS = {
  invalid: "RuneScape names are 1 to 12 letters, numbers, spaces, hyphens or underscores.",
  not_found:
    "The hiscores don't have that name. Check the spelling; a new account needs some training before it appears.",
  unavailable: "The hiscores aren't answering. Try again in a minute.",
};

export const linkModals: ModalHandler = {
  prefix: LINK_PREFIX,
  async execute(interaction, ctx) {
    const game = interaction.customId.split(":")[2];
    if (!isRunescapeGame(game)) return;
    const { guild, user } = interaction;
    if (tooSoon(user.id)) {
      await interaction.reply(notice("One lookup every 10 s.", "caution"));
      return;
    }
    // The form came from the panel, so the panel itself is what changes.
    await interaction.deferUpdate();
    const found = await lookUpRunescape(
      game satisfies RunescapeGame,
      interaction.fields.getTextInputValue("name"),
    );
    if (!found.ok) {
      await interaction.followUp(notice(PROBLEMS[found.reason], "caution"));
      return;
    }
    const before = await listLinks(ctx.db, user.id);
    await upsertLink(ctx.db, {
      ...found.link,
      userId: user.id,
      verified: false,
      source: "claimed",
      details: { ...found.link.details },
    });
    // A first account is shown here, where they linked it. After that their choice stands.
    if (!before.length) await setRosterShare(ctx.db, guild.id, user.id, user.username, true);
    await interaction.editReply(
      cardMessage(
        await currentCard(
          ctx,
          guild.id,
          user.id,
          `Linked **${safeText(found.link.displayName)}**. It shows as claimed: RuneScape can't prove an account is yours.`,
        ),
      ),
    );
    await syncStatRolesFor(ctx, guild, user.id);
  },
};

export const linkSelects: SelectHandler = {
  prefix: LINK_PREFIX,
  async execute(interaction, ctx) {
    const key = interaction.values[0] ?? "";
    const { guild, user } = interaction;
    await interaction.deferUpdate();
    // Only ever one of their own groups: the key is looked up in their list, not trusted.
    const group = groupLinks(await listLinks(ctx.db, user.id)).find((g) => g.key === key);
    let note = "That one was already gone.";
    if (group) {
      const first = group.links[0];
      if (group.wow) await removeProviderLinks(ctx.db, user.id, "wow", group.wow.prefix);
      else await removeLink(ctx.db, user.id, first.id);
      note = `Removed ${group.wow ? groupName(group) : `**${safeText(first.displayName)}**`}.${
        first.source === "discord" ? " Linking from Discord again brings it back." : ""
      }`;
    }
    await interaction.editReply(cardMessage(await currentCard(ctx, guild.id, user.id, note)));
    await syncStatRolesFor(ctx, guild, user.id);
  },
};
