/**
 * Tournament brackets. Pure: seed a single-elimination draw or a round-robin,
 * then advance a confirmed winner. Shared by the bot and the dashboard.
 */

export const TOURNAMENT_KINDS = ["players", "teams"] as const;
export type TournamentKind = (typeof TOURNAMENT_KINDS)[number];
export const isTournamentKind = (v: unknown): v is TournamentKind =>
  typeof v === "string" && (TOURNAMENT_KINDS as readonly string[]).includes(v);

export const TOURNAMENT_FORMATS = ["single_elim", "round_robin"] as const;
export type TournamentFormat = (typeof TOURNAMENT_FORMATS)[number];
export const isTournamentFormat = (v: unknown): v is TournamentFormat =>
  typeof v === "string" && (TOURNAMENT_FORMATS as readonly string[]).includes(v);

export const TOURNAMENT_STATUSES = ["signup", "live", "done", "cancelled"] as const;
export type TournamentStatus = (typeof TOURNAMENT_STATUSES)[number];

export const MATCH_STATUSES = ["pending", "reported", "confirmed", "bye"] as const;
export type MatchStatus = (typeof MATCH_STATUSES)[number];

export const TOURNAMENT_LIMITS = {
  title: 80,
  name: 32,
  entrantsMin: 2,
  entrantsMaxElim: 32,
  entrantsMaxRobin: 16,
  openPerGuild: 5,
} as const;

export function entrantCap(format: TournamentFormat) {
  return format === "round_robin"
    ? TOURNAMENT_LIMITS.entrantsMaxRobin
    : TOURNAMENT_LIMITS.entrantsMaxElim;
}

export function nextPowerOfTwo(n: number) {
  let p = 1;
  while (p < n) p *= 2;
  return p;
}

export interface DrawnMatch {
  round: number;
  slot: number;
  homeId: string | null;
  awayId: string | null;
  winnerId: string | null;
  status: MatchStatus;
}

/** Seed order: first listed is seed 1. Byes go to the top seeds. */
export function drawSingleElim(entrantIds: string[]): DrawnMatch[] {
  const n = entrantIds.length;
  if (n < 2) return [];
  const size = nextPowerOfTwo(n);
  const slots: (string | null)[] = Array.from({ length: size }, (_, i) => entrantIds[i] ?? null);
  const matches: DrawnMatch[] = [];
  const rounds = Math.log2(size);
  for (let slot = 0; slot < size / 2; slot++) {
    const homeId = slots[slot] ?? null;
    const awayId = slots[size - 1 - slot] ?? null;
    const bye = Boolean(homeId) !== Boolean(awayId);
    const winnerId = bye ? (homeId ?? awayId) : null;
    matches.push({
      round: 1,
      slot,
      homeId,
      awayId,
      winnerId,
      status: bye ? "bye" : "pending",
    });
  }
  for (let round = 2; round <= rounds; round++) {
    const count = size / 2 ** round;
    for (let slot = 0; slot < count; slot++) {
      matches.push({
        round,
        slot,
        homeId: null,
        awayId: null,
        winnerId: null,
        status: "pending",
      });
    }
  }
  return fillByes(matches);
}

/** Circle method: each entrant plays every other once. Odd counts get a bye each round. */
export function drawRoundRobin(entrantIds: string[]): DrawnMatch[] {
  const ids = [...entrantIds];
  if (ids.length < 2) return [];
  const bye = ids.length % 2 === 1;
  if (bye) ids.push("");
  const n = ids.length;
  const rounds = n - 1;
  const half = n / 2;
  const matches: DrawnMatch[] = [];
  const rotating = ids.slice(1);
  for (let round = 1; round <= rounds; round++) {
    const lineup = [ids[0] as string, ...rotating];
    for (let slot = 0; slot < half; slot++) {
      const home = lineup[slot] as string;
      const away = lineup[n - 1 - slot] as string;
      if (!home || !away) {
        const present = home || away;
        matches.push({
          round,
          slot,
          homeId: present || null,
          awayId: null,
          winnerId: present || null,
          status: "bye",
        });
      } else {
        matches.push({
          round,
          slot,
          homeId: home,
          awayId: away,
          winnerId: null,
          status: "pending",
        });
      }
    }
    rotating.unshift(rotating.pop() as string);
  }
  return matches;
}

export function drawBracket(format: TournamentFormat, entrantIds: string[]): DrawnMatch[] {
  return format === "round_robin" ? drawRoundRobin(entrantIds) : drawSingleElim(entrantIds);
}

function fillByes(matches: DrawnMatch[]): DrawnMatch[] {
  const byKey = new Map(matches.map((m) => [`${m.round}:${m.slot}`, m]));
  for (const m of matches) {
    if (m.status !== "bye" || !m.winnerId) continue;
    placeWinner(byKey, m.round, m.slot, m.winnerId);
  }
  return [...byKey.values()].sort((a, b) => a.round - b.round || a.slot - b.slot);
}

function placeWinner(
  byKey: Map<string, DrawnMatch>,
  round: number,
  slot: number,
  winnerId: string,
) {
  const next = byKey.get(`${round + 1}:${Math.floor(slot / 2)}`);
  if (!next) return;
  if (slot % 2 === 0) next.homeId = winnerId;
  else next.awayId = winnerId;
  if (next.homeId && next.awayId) next.status = "pending";
}

/**
 * After staff confirm a winner: record it, and in single elimination put them
 * in the next match. Returns the updated list (new objects).
 */
export function applyConfirmedWinner(
  format: TournamentFormat,
  matches: DrawnMatch[],
  round: number,
  slot: number,
  winnerId: string,
): { ok: true; matches: DrawnMatch[]; championId: string | null } | { ok: false; error: string } {
  const copy = matches.map((m) => ({ ...m }));
  const match = copy.find((m) => m.round === round && m.slot === slot);
  if (!match) return { ok: false, error: "That match isn't on this bracket." };
  if (match.status === "confirmed" || match.status === "bye")
    return { ok: false, error: "That match already has a result." };
  if (winnerId !== match.homeId && winnerId !== match.awayId)
    return { ok: false, error: "The winner has to be one of the two sides." };
  match.winnerId = winnerId;
  match.status = "confirmed";
  if (format === "single_elim") {
    const byKey = new Map(copy.map((m) => [`${m.round}:${m.slot}`, m]));
    placeWinner(byKey, round, slot, winnerId);
    const lastRound = Math.max(...copy.map((m) => m.round));
    const final = copy.find((m) => m.round === lastRound && m.slot === 0);
    const championId = final?.status === "confirmed" ? (final.winnerId ?? null) : null;
    return { ok: true, matches: copy, championId };
  }
  const open = copy.some((m) => m.status === "pending" || m.status === "reported");
  const championId = open ? null : (roundRobinStandings(copy)[0]?.id ?? null);
  return { ok: true, matches: copy, championId };
}

export interface Standing {
  id: string;
  wins: number;
  losses: number;
  played: number;
}

export function roundRobinStandings(matches: DrawnMatch[]): Standing[] {
  const table = new Map<string, Standing>();
  const row = (id: string) => {
    const hit = table.get(id);
    if (hit) return hit;
    const made = { id, wins: 0, losses: 0, played: 0 };
    table.set(id, made);
    return made;
  };
  for (const m of matches) {
    if (m.homeId) row(m.homeId);
    if (m.awayId) row(m.awayId);
    if (m.status !== "confirmed" || !m.winnerId || !m.homeId || !m.awayId) continue;
    const winner = row(m.winnerId);
    const loser = row(m.winnerId === m.homeId ? m.awayId : m.homeId);
    winner.wins++;
    winner.played++;
    loser.losses++;
    loser.played++;
  }
  return [...table.values()].sort(
    (a, b) => b.wins - a.wins || a.losses - b.losses || a.id.localeCompare(b.id),
  );
}

export function roundLabel(format: TournamentFormat, round: number, lastRound: number) {
  if (format === "round_robin") return `Round ${round}`;
  const left = lastRound - round;
  if (left === 0) return "Final";
  if (left === 1) return "Semifinals";
  if (left === 2) return "Quarterfinals";
  return `Round ${round}`;
}
