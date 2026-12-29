import {
  answerScrim,
  cancelScrim,
  cancelTournament,
  confirmMatch,
  countOpenTournaments,
  createScrim,
  createTournament,
  getOpsTimezone,
  getScrim,
  getTournament,
  isTournamentFormat,
  isTournamentKind,
  leaveTournament,
  listEntrants,
  listMatches,
  listScrims,
  listTournaments,
  reportMatch,
  setScrimMessage,
  setTournamentMessage,
  signUpEntrant,
  startTournament,
  TOURNAMENT_LIMITS,
} from "@garrison/db";
import { ModalBuilder, PermissionFlagsBits, TextInputBuilder, TextInputStyle } from "discord.js";
import { ephemeral, guildCommand } from "../../commands/builders.js";
import type { ButtonHandler, Command, ModalHandler } from "../../commands/types.js";
import { cardEdit, cardMessage, cardReply, notice, publicNotice } from "../../lib/card.js";
import { ensureGuild } from "../../lib/guild-registry.js";
import { slash } from "../../lib/slash.js";
import { parseWhen } from "../ops/when.js";
import { bracketCard, CUP_PREFIX, SCRIM_PREFIX, scrimCard, signupCard } from "./card.js";

const UUID = /^[0-9a-f-]{36}$/;
const NAME = /^[\p{L}\p{N} +'._-]{1,32}$/u;

const staff = (interaction: { memberPermissions: { has: (p: bigint) => boolean } | null }) =>
  Boolean(interaction.memberPermissions?.has(PermissionFlagsBits.ManageEvents));

async function refreshSignup(
  ctx: Parameters<Command["execute"]>[1],
  guild: { id: string; channels: { cache: Map<string, unknown> } },
  eventId: string,
) {
  const event = await getTournament(ctx.db, guild.id, eventId);
  if (!event?.messageId) return;
  const channel = guild.channels.cache.get(event.channelId) as
    | { messages?: { fetch: (id: string) => Promise<{ edit: (p: unknown) => Promise<unknown> }> } }
    | undefined;
  const message = await channel?.messages?.fetch(event.messageId).catch(() => null);
  if (!message) return;
  const entrants = await listEntrants(ctx.db, event.id);
  const card =
    event.status === "signup"
      ? signupCard(event, entrants)
      : bracketCard(event, entrants, await listMatches(ctx.db, event.id));
  await message.edit(cardEdit(message as never, card)).catch(() => {});
}

export const tournament: Command = {
  data: guildCommand(
    "tournament",
    "Run a tournament: sign-ups, a bracket, and match results.",
    null,
  )
    .addSubcommand((s) =>
      s
        .setName("create")
        .setDescription("Open sign-ups for a tournament in this channel")
        .addStringOption((o) =>
          o.setName("title").setDescription("Tournament name").setRequired(true).setMaxLength(80),
        )
        .addStringOption((o) =>
          o
            .setName("kind")
            .setDescription("Who signs up")
            .setRequired(true)
            .addChoices({ name: "Players", value: "players" }, { name: "Teams", value: "teams" }),
        )
        .addStringOption((o) =>
          o
            .setName("format")
            .setDescription("How the bracket is drawn")
            .addChoices(
              { name: "Single elimination", value: "single_elim" },
              { name: "Round robin", value: "round_robin" },
            ),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("signup")
        .setDescription("Sign up for an open tournament")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addStringOption((o) =>
          o.setName("name").setDescription("Your name or team name").setMaxLength(32),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("leave")
        .setDescription("Leave a tournament that hasn't started")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("start")
        .setDescription("Close sign-ups and draw the bracket")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("report")
        .setDescription("A captain reports who won a match")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((o) =>
          o.setName("round").setDescription("Round number").setRequired(true).setMinValue(1),
        )
        .addIntegerOption((o) =>
          o
            .setName("slot")
            .setDescription("Match number in that round, starting at 1")
            .setRequired(true)
            .setMinValue(1),
        )
        .addStringOption((o) =>
          o.setName("winner").setDescription("The winning player or team name").setRequired(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("confirm")
        .setDescription("Staff confirm a reported match")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        )
        .addIntegerOption((o) =>
          o.setName("round").setDescription("Round number").setRequired(true).setMinValue(1),
        )
        .addIntegerOption((o) =>
          o
            .setName("slot")
            .setDescription("Match number in that round, starting at 1")
            .setRequired(true)
            .setMinValue(1),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("bracket")
        .setDescription("Show a tournament's bracket")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) =>
      s
        .setName("cancel")
        .setDescription("Cancel a tournament")
        .addStringOption((o) =>
          o
            .setName("tournament")
            .setDescription("Which tournament")
            .setRequired(true)
            .setAutocomplete(true),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("List this server's tournaments"))
    .toJSON(),

  async autocomplete(interaction, ctx) {
    const q = interaction.options.getFocused().toLowerCase();
    const rows = await listTournaments(ctx.db, interaction.guild.id, 25);
    await interaction.respond(
      rows
        .filter((t) => t.status !== "cancelled" && t.title.toLowerCase().includes(q))
        .slice(0, 25)
        .map((t) => ({ name: `${t.title} (${t.status})`.slice(0, 100), value: t.id })),
    );
  },

  async execute(interaction, ctx) {
    await ensureGuild(ctx, interaction.guild);
    const sub = interaction.options.getSubcommand();
    if (sub === "list") {
      const rows = await listTournaments(ctx.db, interaction.guild.id, 10);
      await interaction.reply(
        rows.length
          ? publicNotice(rows.map((t) => `**${t.title}** · ${t.status}`).join("\n"), "intel")
          : publicNotice("No tournaments yet. Staff open one with /tournament create.", "intel"),
      );
      return;
    }

    if (sub === "create") {
      if (!staff(interaction)) {
        await interaction.reply(notice("Creating a tournament needs Manage Events.", "caution"));
        return;
      }
      if (
        (await countOpenTournaments(ctx.db, interaction.guild.id)) >= TOURNAMENT_LIMITS.openPerGuild
      ) {
        await interaction.reply(
          notice(
            `This server already has ${TOURNAMENT_LIMITS.openPerGuild} open tournaments.`,
            "caution",
          ),
        );
        return;
      }
      const kind = interaction.options.getString("kind", true);
      const format = interaction.options.getString("format") ?? "single_elim";
      if (!isTournamentKind(kind) || !isTournamentFormat(format)) {
        await interaction.reply(notice("Pick players or teams, and a format.", "caution"));
        return;
      }
      const event = await createTournament(ctx.db, {
        guildId: interaction.guild.id,
        channelId: interaction.channelId,
        hostId: interaction.user.id,
        title: interaction.options.getString("title", true),
        kind,
        format,
      });
      if (!event) {
        await interaction.reply(notice("Give the tournament a name.", "caution"));
        return;
      }
      await interaction.reply(cardMessage(signupCard(event, [])));
      const posted = await interaction.fetchReply();
      await setTournamentMessage(ctx.db, event.id, posted.id);
      return;
    }

    const id = interaction.options.getString("tournament", true);
    const event = UUID.test(id) ? await getTournament(ctx.db, interaction.guild.id, id) : null;
    if (!event) {
      await interaction.reply(notice("That tournament isn't on this server.", "alert"));
      return;
    }

    if (sub === "signup") {
      const name =
        interaction.options.getString("name")?.trim() ||
        (event.kind === "players" ? interaction.member.displayName : "");
      if (!NAME.test(name)) {
        await interaction.reply(
          notice("Give a name with letters and numbers, up to 32 characters.", "caution"),
        );
        return;
      }
      const result = await signUpEntrant(ctx.db, event.id, interaction.user.id, name);
      if (!result.ok) {
        const msg = {
          not_found: "That tournament isn't on this server.",
          closed: "Sign-ups for that tournament are closed.",
          name: "Give a name with letters and numbers, up to 32 characters.",
          already: "You're already signed up.",
          taken: "That name is already signed up.",
          full: "That tournament is full.",
        }[result.reason];
        await interaction.reply(notice(msg, "caution"));
        return;
      }
      await refreshSignup(ctx, interaction.guild, event.id);
      await interaction.reply(notice(`Signed up as ${name}.`, "go"));
      return;
    }

    if (sub === "leave") {
      const result = await leaveTournament(ctx.db, event.id, interaction.user.id);
      if (!result.ok) {
        await interaction.reply(
          notice(
            result.reason === "closed"
              ? "That tournament has already started."
              : "You're not signed up.",
            "caution",
          ),
        );
        return;
      }
      await refreshSignup(ctx, interaction.guild, event.id);
      await interaction.reply(notice("Left the tournament.", "intel"));
      return;
    }

    if (sub === "start") {
      if (!staff(interaction) && interaction.user.id !== event.hostId) {
        await interaction.reply(notice("Starting a tournament needs Manage Events.", "caution"));
        return;
      }
      const started = await startTournament(ctx.db, interaction.guild.id, event.id);
      if (!started.ok) {
        await interaction.reply(
          notice(
            started.reason === "few"
              ? "Need at least 2 sign-ups to start."
              : "That tournament can't start.",
            "caution",
          ),
        );
        return;
      }
      const [entrants, matches] = await Promise.all([
        listEntrants(ctx.db, event.id),
        listMatches(ctx.db, event.id),
      ]);
      await refreshSignup(ctx, interaction.guild, event.id);
      await interaction.reply(
        cardReply(bracketCard(started.event, entrants, matches), { ephemeral: false }),
      );
      return;
    }

    if (sub === "bracket") {
      const [entrants, matches] = await Promise.all([
        listEntrants(ctx.db, event.id),
        listMatches(ctx.db, event.id),
      ]);
      await interaction.reply(
        event.status === "signup"
          ? cardReply(signupCard(event, entrants), { ephemeral: false })
          : cardReply(bracketCard(event, entrants, matches), { ephemeral: false }),
      );
      return;
    }

    if (sub === "cancel") {
      if (!staff(interaction) && interaction.user.id !== event.hostId) {
        await interaction.reply(notice("Canceling a tournament needs Manage Events.", "caution"));
        return;
      }
      const cancelled = await cancelTournament(ctx.db, interaction.guild.id, event.id);
      if (!cancelled) {
        await interaction.reply(notice("That tournament is already over.", "caution"));
        return;
      }
      await refreshSignup(ctx, interaction.guild, event.id);
      await interaction.reply(notice(`Canceled ${event.title}.`, "intel"));
      return;
    }

    const round = interaction.options.getInteger("round", true);
    const slot = interaction.options.getInteger("slot", true) - 1;
    const matches = await listMatches(ctx.db, event.id);
    const match = matches.find((m) => m.round === round && m.slot === slot);
    if (!match) {
      await interaction.reply(notice("That match isn't on this bracket.", "caution"));
      return;
    }
    const entrants = await listEntrants(ctx.db, event.id);

    if (sub === "report") {
      const winnerName = interaction.options.getString("winner", true).trim().toLowerCase();
      const winner = entrants.find((e) => e.name.toLowerCase() === winnerName);
      if (!winner) {
        await interaction.reply(
          notice("Name the winning player or team as they signed up.", "caution"),
        );
        return;
      }
      const reported = await reportMatch(
        ctx.db,
        interaction.guild.id,
        match.id,
        interaction.user.id,
        winner.id,
        staff(interaction),
      );
      if (!reported.ok) {
        const msg = {
          not_found: "That match isn't on this bracket.",
          closed: "That tournament isn't live.",
          done: "That match already has a result.",
          waiting: "That match is waiting for both sides.",
          winner: "The winner has to be one of the two sides.",
          captain: "Only a captain in that match, or staff, can report it.",
        }[reported.reason];
        await interaction.reply(notice(msg, "caution"));
        return;
      }
      await refreshSignup(ctx, interaction.guild, event.id);
      await interaction.reply(
        notice(
          `Reported ${winner.name} as the winner. Staff confirm with ${slash("tournament confirm")}.`,
          "go",
        ),
      );
      return;
    }

    if (sub === "confirm") {
      if (!staff(interaction)) {
        await interaction.reply(notice("Confirming a match needs Manage Events.", "caution"));
        return;
      }
      const confirmed = await confirmMatch(
        ctx.db,
        interaction.guild.id,
        match.id,
        interaction.user.id,
      );
      if (!confirmed.ok) {
        await interaction.reply(
          notice(
            confirmed.reason === "unreported"
              ? "A captain needs to report the winner first."
              : "That match can't be confirmed.",
            "caution",
          ),
        );
        return;
      }
      await refreshSignup(ctx, interaction.guild, event.id);
      const champ = confirmed.championId
        ? entrants.find((e) => e.id === confirmed.championId)?.name
        : null;
      await interaction.reply(
        notice(
          champ ? `Confirmed. ${champ} wins ${event.title}.` : "Confirmed. The bracket is updated.",
          "go",
        ),
      );
    }
  },
};

export const scrim: Command = {
  data: guildCommand("scrim", "Challenge another team to a scrim.", null)
    .addSubcommand((s) =>
      s
        .setName("challenge")
        .setDescription("Post a scrim challenge")
        .addStringOption((o) =>
          o.setName("home").setDescription("Your team name").setRequired(true).setMaxLength(32),
        )
        .addStringOption((o) =>
          o.setName("away").setDescription("The other team").setRequired(true).setMaxLength(32),
        )
        .addUserOption((o) =>
          o.setName("captain").setDescription("Who answers for the other team").setRequired(true),
        )
        .addStringOption((o) =>
          o
            .setName("when")
            .setDescription('When it starts, like "2026-11-12 8pm" or 2h')
            .setRequired(true),
        )
        .addStringOption((o) =>
          o.setName("note").setDescription("Optional note").setMaxLength(200),
        ),
    )
    .addSubcommand((s) => s.setName("list").setDescription("Upcoming scrims"))
    .addSubcommand((s) =>
      s
        .setName("cancel")
        .setDescription("Cancel a scrim")
        .addStringOption((o) =>
          o.setName("id").setDescription("Scrim ID from the card").setRequired(true),
        ),
    )
    .toJSON(),
  async execute(interaction, ctx) {
    await ensureGuild(ctx, interaction.guild);
    const sub = interaction.options.getSubcommand();
    if (sub === "list") {
      const rows = (await listScrims(ctx.db, interaction.guild.id)).filter((s) =>
        ["pending", "accepted"].includes(s.status),
      );
      await interaction.reply(
        rows.length
          ? publicNotice(
              rows
                .slice(0, 10)
                .map((s) => `**${s.homeName}** vs **${s.awayName}** · ${s.status}`)
                .join("\n"),
              "intel",
            )
          : publicNotice("No scrims coming up. Challenge a team with /scrim challenge.", "intel"),
      );
      return;
    }
    if (sub === "cancel") {
      const id = interaction.options.getString("id", true);
      const row = UUID.test(id) ? await getScrim(ctx.db, interaction.guild.id, id) : null;
      if (!row) {
        await interaction.reply(notice("That scrim isn't on this server.", "alert"));
        return;
      }
      if (!staff(interaction) && interaction.user.id !== row.hostId) {
        await interaction.reply(
          notice("Only the challenger or staff can cancel this scrim.", "caution"),
        );
        return;
      }
      const cancelled = await cancelScrim(ctx.db, interaction.guild.id, row.id);
      await interaction.reply(
        cancelled
          ? notice("Canceled the scrim.", "intel")
          : notice("That scrim is already closed.", "caution"),
      );
      return;
    }
    const home = interaction.options.getString("home", true).trim();
    const away = interaction.options.getString("away", true).trim();
    if (!NAME.test(home) || !NAME.test(away)) {
      await interaction.reply(
        notice("Team names use letters and numbers, up to 32 characters.", "caution"),
      );
      return;
    }
    const captain = interaction.options.getUser("captain", true);
    if (captain.bot || captain.id === interaction.user.id) {
      await interaction.reply(notice("Pick the other team's captain.", "caution"));
      return;
    }
    const tz = await getOpsTimezone(ctx.db, interaction.guild.id);
    const when = parseWhen(interaction.options.getString("when", true), tz);
    if (!when.ok) {
      await interaction.reply(notice(when.error, "caution"));
      return;
    }
    const created = await createScrim(ctx.db, {
      guildId: interaction.guild.id,
      channelId: interaction.channelId,
      hostId: interaction.user.id,
      homeName: home,
      awayName: away,
      awayCaptainId: captain.id,
      startsAt: when.value,
      timezone: tz,
      note: interaction.options.getString("note"),
    });
    if (!created) {
      await interaction.reply(notice("Couldn't post that scrim. Try again.", "alert"));
      return;
    }
    await interaction.reply(cardMessage(scrimCard(created)));
    const posted = await interaction.fetchReply();
    await setScrimMessage(ctx.db, created.id, posted.id);
  },
};

export const tournamentButtons: ButtonHandler = {
  prefix: CUP_PREFIX,
  async execute(interaction, ctx) {
    const [, action, id] = interaction.customId.split(":");
    if (!id || !UUID.test(id) || (action !== "join" && action !== "leave")) return;
    const event = await getTournament(ctx.db, interaction.guild.id, id);
    if (!event) {
      await interaction.reply(notice("That tournament isn't on this server.", "alert"));
      return;
    }
    if (action === "leave") {
      await interaction.deferUpdate();
      const result = await leaveTournament(ctx.db, event.id, interaction.user.id);
      const fresh = await getTournament(ctx.db, interaction.guild.id, event.id);
      if (fresh)
        await interaction.editReply(
          cardEdit(interaction.message, signupCard(fresh, await listEntrants(ctx.db, fresh.id))),
        );
      if (!result.ok)
        await interaction.followUp({
          ...notice(
            result.reason === "closed" ? "Sign-ups are closed." : "You're not signed up.",
            "caution",
          ),
          ...ephemeral,
        });
      return;
    }
    if (event.kind === "teams") {
      await interaction.showModal(
        new ModalBuilder()
          .setCustomId(`${CUP_PREFIX}:name:${event.id}`)
          .setTitle("Team name")
          .addComponents(
            new TextInputBuilder()
              .setCustomId("name")
              .setLabel("Team name")
              .setStyle(TextInputStyle.Short)
              .setRequired(true)
              .setMaxLength(32),
          ),
      );
      return;
    }
    await interaction.deferUpdate();
    const result = await signUpEntrant(
      ctx.db,
      event.id,
      interaction.user.id,
      interaction.member.displayName.slice(0, 32),
    );
    const fresh = await getTournament(ctx.db, interaction.guild.id, event.id);
    if (fresh)
      await interaction.editReply(
        cardEdit(interaction.message, signupCard(fresh, await listEntrants(ctx.db, fresh.id))),
      );
    if (!result.ok)
      await interaction.followUp({
        ...notice(
          result.reason === "full"
            ? "That tournament is full."
            : result.reason === "already"
              ? "You're already signed up."
              : "Couldn't sign you up.",
          "caution",
        ),
        ...ephemeral,
      });
  },
};

export const tournamentModals: ModalHandler = {
  prefix: CUP_PREFIX,
  async execute(interaction, ctx) {
    const [, action, id] = interaction.customId.split(":");
    if (action !== "name" || !id || !UUID.test(id)) return;
    await interaction.deferReply(ephemeral);
    const name = interaction.fields.getTextInputValue("name").trim();
    if (!NAME.test(name)) {
      await interaction.editReply(
        notice("Use letters and numbers for the team name, up to 32 characters.", "caution"),
      );
      return;
    }
    const result = await signUpEntrant(ctx.db, id, interaction.user.id, name);
    if (!result.ok) {
      await interaction.editReply(notice("Couldn't sign that team up.", "caution"));
      return;
    }
    await refreshSignup(ctx, interaction.guild, id);
    await interaction.editReply(notice(`Signed up ${name}.`, "go"));
  },
};

export const scrimButtons: ButtonHandler = {
  prefix: SCRIM_PREFIX,
  async execute(interaction, ctx) {
    const [, action, id] = interaction.customId.split(":");
    if (!id || !UUID.test(id) || (action !== "accept" && action !== "decline")) return;
    await interaction.deferUpdate();
    const result = await answerScrim(
      ctx.db,
      interaction.guild.id,
      id,
      interaction.user.id,
      action === "accept",
      staff(interaction),
    );
    const fresh = await getScrim(ctx.db, interaction.guild.id, id);
    if (fresh) await interaction.editReply(cardEdit(interaction.message, scrimCard(fresh)));
    if (!result.ok)
      await interaction.followUp({
        ...notice(
          result.reason === "captain"
            ? "Only the challenged captain or staff can answer this."
            : "That scrim is already closed.",
          "caution",
        ),
        ...ephemeral,
      });
  },
};
