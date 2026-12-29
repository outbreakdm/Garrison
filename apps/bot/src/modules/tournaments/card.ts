import type { Scrim, Tournament, TournamentEntrant, TournamentMatch } from "@garrison/db";
import { roundLabel } from "@garrison/db";
import { ButtonBuilder, ButtonStyle } from "discord.js";
import { type Card, capped, ts } from "../../lib/card.js";
import { safeText } from "../../lib/text.js";

export const CUP_PREFIX = "cup";
export const SCRIM_PREFIX = "scrim";

const FORMAT = { single_elim: "Single elimination", round_robin: "Round robin" } as const;
const KIND = { players: "Players", teams: "Teams" } as const;

export function signupCard(event: Tournament, entrants: TournamentEntrant[]): Card {
  const open = event.status === "signup";
  const lines = entrants.map((e, i) => `${i + 1}. **${safeText(e.name)}** · <@${e.captainId}>`);
  return {
    tone: open ? "volt" : "intel",
    title: event.title,
    status: open
      ? `${entrants.length}/${event.maxEntrants}`
      : event.status === "cancelled"
        ? "Canceled"
        : "Started",
    lead: `${KIND[event.kind as keyof typeof KIND] ?? event.kind} · ${FORMAT[event.format as keyof typeof FORMAT] ?? event.format}`,
    blocks: [
      {
        text: lines.length
          ? capped(lines, 20).join("\n")
          : open
            ? "Nobody has signed up yet."
            : "No one signed up.",
      },
    ],
    actions: open
      ? [
          new ButtonBuilder()
            .setCustomId(`${CUP_PREFIX}:join:${event.id}`)
            .setLabel(event.kind === "teams" ? "Sign up a team" : "Sign up")
            .setStyle(ButtonStyle.Primary),
          new ButtonBuilder()
            .setCustomId(`${CUP_PREFIX}:leave:${event.id}`)
            .setLabel("Leave")
            .setStyle(ButtonStyle.Secondary),
        ]
      : [],
    module: "ops",
    ref: "Tournament",
    at: event.createdAt,
  };
}

export function bracketCard(
  event: Tournament,
  entrants: TournamentEntrant[],
  matches: TournamentMatch[],
): Card {
  const names = new Map(entrants.map((e) => [e.id, e.name]));
  const last = matches.reduce((n, m) => Math.max(n, m.round), 1);
  const format = event.format as "single_elim" | "round_robin";
  const blocks: Card["blocks"] = [];
  for (let round = 1; round <= last; round++) {
    const rows = matches.filter((m) => m.round === round);
    if (!rows.length) continue;
    const lines = rows.map((m) => matchLine(m, names));
    blocks.push({
      text: `**${roundLabel(format, round, last)}**\n${capped(lines, 12).join("\n")}`,
    });
  }
  const champ = event.championId ? names.get(event.championId) : null;
  return {
    tone: event.status === "done" ? "go" : "volt",
    title: event.title,
    status:
      event.status === "done" ? "Finished" : event.status === "cancelled" ? "Canceled" : "Live",
    lead: champ ? `Winner: ${safeText(champ)}` : FORMAT[format],
    blocks: blocks.length ? blocks : [{ text: "The bracket isn't drawn yet." }],
    module: "ops",
    ref: "Bracket",
    at: event.startedAt ?? event.createdAt,
  };
}

function matchLine(m: TournamentMatch, names: Map<string, string>) {
  const home = m.homeId ? safeText(names.get(m.homeId) ?? "Unknown") : "TBD";
  const away = m.awayId
    ? safeText(names.get(m.awayId) ?? "Unknown")
    : m.status === "bye"
      ? "bye"
      : "TBD";
  if (m.status === "bye") return `${home} advances`;
  if (m.status === "confirmed" && m.winnerId)
    return `${home} vs ${away} · **${safeText(names.get(m.winnerId) ?? "Winner")}**`;
  if (m.status === "reported" && m.reportedWinnerId)
    return `${home} vs ${away} · reported ${safeText(names.get(m.reportedWinnerId) ?? "a winner")}, waiting for staff`;
  if (m.homeId && m.awayId) return `${home} vs ${away}`;
  return `${home} vs ${away}`;
}

export function scrimCard(scrim: Scrim): Card {
  const status =
    scrim.status === "accepted"
      ? "Accepted"
      : scrim.status === "declined"
        ? "Declined"
        : scrim.status === "cancelled"
          ? "Canceled"
          : "Waiting";
  return {
    tone: scrim.status === "accepted" ? "go" : scrim.status === "pending" ? "volt" : "intel",
    title: `${scrim.homeName} vs ${scrim.awayName}`,
    status,
    lead: ts(scrim.startsAt, "F"),
    blocks: [
      {
        text: [
          `Challenged by <@${scrim.hostId}>.`,
          `<@${scrim.awayCaptainId}> answers for ${safeText(scrim.awayName)}.`,
          scrim.note ? safeText(scrim.note) : "",
        ]
          .filter(Boolean)
          .join("\n"),
      },
    ],
    actions:
      scrim.status === "pending"
        ? [
            new ButtonBuilder()
              .setCustomId(`${SCRIM_PREFIX}:accept:${scrim.id}`)
              .setLabel("Accept")
              .setStyle(ButtonStyle.Primary),
            new ButtonBuilder()
              .setCustomId(`${SCRIM_PREFIX}:decline:${scrim.id}`)
              .setLabel("Decline")
              .setStyle(ButtonStyle.Secondary),
          ]
        : [],
    module: "ops",
    ref: "Scrim",
    at: scrim.createdAt,
  };
}
