import { linkProviders } from "@garrison/brand";
import { getRoster, groupLinks } from "@garrison/db";
import { guildCommand } from "../../commands/builders.js";
import type { Command } from "../../commands/types.js";
import { capped, cardReply, notice } from "../../lib/card.js";
import { slash } from "../../lib/slash.js";
import { describeGroup, providerLabel } from "./format.js";
import {
  rosterAdd,
  rosterAutocomplete,
  rosterMain,
  rosterMine,
  rosterRemove,
  rosterTeam,
} from "./raid-roster.js";

const PROVIDER_CHOICES = Object.entries(linkProviders).map(([value, p]) => ({
  name: p.label,
  value,
}));
const ROSTER_LIMIT = 25;

/** The public views post a card; each person gets one every 10 s. */
const lastUse = new Map<string, number>();
function rateLimited(userId: string) {
  const now = Date.now();
  if (now - (lastUse.get(userId) ?? 0) < 10_000) return true;
  lastUse.set(userId, now);
  if (lastUse.size > 50_000) lastUse.clear();
  return false;
}

export const roster: Command = {
  data: guildCommand(
    "roster",
    "Your raid characters, a team's roster, and shared game accounts.",
    null,
  )
    .addSubcommand((s) =>
      s
        .setName("team")
        .setDescription("Show a raid team: who's on it and their main characters")
        .addStringOption((o) =>
          o
            .setName("team")
            .setDescription("Which team (the first one if left out)")
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("add")
        .setDescription("Add one of your characters to this server's roster")
        .addStringOption((o) =>
          o
            .setName("name")
            .setDescription("The character's name")
            .setRequired(true)
            .setMaxLength(32),
        )
        .addStringOption((o) =>
          o.setName("class").setDescription("Class").setMaxLength(24).setAutocomplete(true),
        )
        .addStringOption((o) =>
          o.setName("spec").setDescription("Spec").setMaxLength(24).setAutocomplete(true),
        )
        .addStringOption((o) =>
          o
            .setName("role")
            .setDescription("Tank, Healer, DPS or your own (WoW: from the spec)")
            .setMaxLength(20)
            .setAutocomplete(true),
        )
        .addBooleanOption((o) => o.setName("main").setDescription("Make it your main")),
    )
    .addSubcommand((s) =>
      s
        .setName("remove")
        .setDescription("Remove one of your characters")
        .addStringOption((o) =>
          o
            .setName("character")
            .setDescription("Which one")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("main")
        .setDescription("Choose your main character")
        .addStringOption((o) =>
          o
            .setName("character")
            .setDescription("Which one")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) => s.setName("mine").setDescription("Your characters and teams here"))
    .addSubcommand((s) =>
      s
        .setName("accounts")
        .setDescription("Game accounts members have chosen to share in this server")
        .addStringOption((o) =>
          o
            .setName("game")
            .setDescription("Only this game")
            .addChoices(...PROVIDER_CHOICES),
        ),
    )
    .toJSON(),
  autocomplete: rosterAutocomplete,
  async execute(interaction, ctx) {
    const sub = interaction.options.getSubcommand();
    // The public views post a card; each person gets one every 10 s.
    if ((sub === "team" || sub === "accounts") && rateLimited(interaction.user.id)) {
      await interaction.reply(notice("One roster view every 10 s.", "caution"));
      return;
    }
    if (sub === "team") return rosterTeam(interaction, ctx);
    if (sub === "add") return rosterAdd(interaction, ctx);
    if (sub === "remove") return rosterRemove(interaction, ctx);
    if (sub === "main") return rosterMain(interaction, ctx);
    if (sub === "mine") return rosterMine(interaction, ctx);
    const provider = interaction.options.getString("game") ?? undefined;
    if (provider && !Object.hasOwn(linkProviders, provider)) return;
    const members = await getRoster(ctx.db, interaction.guild.id, provider);
    const lines = members
      .slice(0, ROSTER_LIMIT)
      .flatMap((m) => groupLinks(m.links).map((g) => `<@${m.userId}> · ${describeGroup(g)}`));
    await interaction.reply(
      cardReply(
        {
          tone: "intel",
          title: provider ? `Game accounts · ${providerLabel(provider)}` : "Game accounts",
          lead: lines.length
            ? undefined
            : `Nobody has shared accounts here yet. Link yours with ${slash("link")}.`,
          blocks: lines.length
            ? [
                {
                  text: capped(lines, 40)
                    .map((l) => `- ${l}`)
                    .join("\n"),
                },
              ]
            : [],
          module: "barracks",
          ref: `${members.length} ${members.length === 1 ? "member" : "members"}`,
        },
        { ephemeral: false },
      ),
    );
  },
};
