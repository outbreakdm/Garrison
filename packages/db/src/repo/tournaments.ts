import { and, asc, count, desc, eq, inArray, isNull } from "drizzle-orm";
import {
  applyConfirmedWinner,
  drawBracket,
  entrantCap,
  TOURNAMENT_LIMITS,
  type TournamentFormat,
  type TournamentKind,
} from "../bracket";
import type { Db } from "../client";
import { scrims, tournamentEntrants, tournamentMatches, tournaments } from "../schema";

export async function countOpenTournaments(db: Db, guildId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(tournaments)
    .where(and(eq(tournaments.guildId, guildId), inArray(tournaments.status, ["signup", "live"])));
  return row?.n ?? 0;
}

export async function createTournament(
  db: Db,
  input: {
    guildId: string;
    channelId: string;
    hostId: string;
    title: string;
    kind: TournamentKind;
    format: TournamentFormat;
  },
) {
  const title = input.title.trim().slice(0, TOURNAMENT_LIMITS.title);
  if (!title) return null;
  const [row] = await db
    .insert(tournaments)
    .values({
      guildId: input.guildId,
      channelId: input.channelId,
      hostId: input.hostId,
      title,
      kind: input.kind,
      format: input.format,
      maxEntrants: entrantCap(input.format),
    })
    .returning();
  return row ?? null;
}

export async function setTournamentMessage(db: Db, id: string, messageId: string) {
  await db.update(tournaments).set({ messageId }).where(eq(tournaments.id, id));
}

export async function getTournament(db: Db, guildId: string, id: string) {
  const [row] = await db
    .select()
    .from(tournaments)
    .where(and(eq(tournaments.id, id), eq(tournaments.guildId, guildId)));
  return row ?? null;
}

export async function listTournaments(db: Db, guildId: string, limit = 20) {
  return db
    .select()
    .from(tournaments)
    .where(eq(tournaments.guildId, guildId))
    .orderBy(desc(tournaments.createdAt))
    .limit(limit);
}

export async function listEntrants(db: Db, tournamentId: string) {
  return db
    .select()
    .from(tournamentEntrants)
    .where(
      and(eq(tournamentEntrants.tournamentId, tournamentId), isNull(tournamentEntrants.leftAt)),
    )
    .orderBy(asc(tournamentEntrants.signedUpAt));
}

export async function listMatches(db: Db, tournamentId: string) {
  return db
    .select()
    .from(tournamentMatches)
    .where(eq(tournamentMatches.tournamentId, tournamentId))
    .orderBy(asc(tournamentMatches.round), asc(tournamentMatches.slot));
}

export async function signUpEntrant(db: Db, tournamentId: string, captainId: string, name: string) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .for("update");
    if (!event) return { ok: false as const, reason: "not_found" as const };
    if (event.status !== "signup") return { ok: false as const, reason: "closed" as const };
    const label = name.trim().slice(0, TOURNAMENT_LIMITS.name);
    if (!label) return { ok: false as const, reason: "name" as const };
    const current = await tx
      .select()
      .from(tournamentEntrants)
      .where(
        and(eq(tournamentEntrants.tournamentId, tournamentId), isNull(tournamentEntrants.leftAt)),
      );
    if (current.some((e) => e.captainId === captainId))
      return { ok: false as const, reason: "already" as const };
    if (current.some((e) => e.name.toLowerCase() === label.toLowerCase()))
      return { ok: false as const, reason: "taken" as const };
    if (current.length >= event.maxEntrants) return { ok: false as const, reason: "full" as const };
    const [entrant] = await tx
      .insert(tournamentEntrants)
      .values({ tournamentId, captainId, name: label })
      .returning();
    return { ok: true as const, event, entrant };
  });
}

export async function leaveTournament(db: Db, tournamentId: string, captainId: string) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(tournaments)
      .where(eq(tournaments.id, tournamentId))
      .for("update");
    if (!event) return { ok: false as const, reason: "not_found" as const };
    if (event.status !== "signup") return { ok: false as const, reason: "closed" as const };
    const gone = await tx
      .update(tournamentEntrants)
      .set({ leftAt: new Date() })
      .where(
        and(
          eq(tournamentEntrants.tournamentId, tournamentId),
          eq(tournamentEntrants.captainId, captainId),
          isNull(tournamentEntrants.leftAt),
        ),
      )
      .returning();
    if (!gone.length) return { ok: false as const, reason: "not_in" as const };
    return { ok: true as const, event };
  });
}

export async function startTournament(db: Db, guildId: string, id: string) {
  return db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.id, id), eq(tournaments.guildId, guildId)))
      .for("update");
    if (!event) return { ok: false as const, reason: "not_found" as const };
    if (event.status !== "signup") return { ok: false as const, reason: "closed" as const };
    const entrants = await tx
      .select()
      .from(tournamentEntrants)
      .where(and(eq(tournamentEntrants.tournamentId, id), isNull(tournamentEntrants.leftAt)))
      .orderBy(asc(tournamentEntrants.signedUpAt));
    if (entrants.length < TOURNAMENT_LIMITS.entrantsMin)
      return { ok: false as const, reason: "few" as const };
    for (const [i, e] of entrants.entries()) {
      await tx
        .update(tournamentEntrants)
        .set({ seed: i + 1 })
        .where(eq(tournamentEntrants.id, e.id));
    }
    const drawn = drawBracket(
      event.format as TournamentFormat,
      entrants.map((e) => e.id),
    );
    if (drawn.length)
      await tx.insert(tournamentMatches).values(
        drawn.map((m) => ({
          tournamentId: id,
          round: m.round,
          slot: m.slot,
          homeId: m.homeId,
          awayId: m.awayId,
          winnerId: m.winnerId,
          status: m.status,
        })),
      );
    const [live] = await tx
      .update(tournaments)
      .set({ status: "live", startedAt: new Date() })
      .where(eq(tournaments.id, id))
      .returning();
    return { ok: true as const, event: live ?? event };
  });
}

export async function reportMatch(
  db: Db,
  guildId: string,
  matchId: string,
  reporterId: string,
  winnerId: string,
  staff: boolean,
) {
  return db.transaction(async (tx) => {
    const [match] = await tx
      .select()
      .from(tournamentMatches)
      .where(eq(tournamentMatches.id, matchId))
      .for("update");
    if (!match) return { ok: false as const, reason: "not_found" as const };
    const [event] = await tx
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.id, match.tournamentId), eq(tournaments.guildId, guildId)));
    if (!event || event.status !== "live") return { ok: false as const, reason: "closed" as const };
    if (match.status !== "pending" && match.status !== "reported")
      return { ok: false as const, reason: "done" as const };
    if (!match.homeId || !match.awayId) return { ok: false as const, reason: "waiting" as const };
    if (winnerId !== match.homeId && winnerId !== match.awayId)
      return { ok: false as const, reason: "winner" as const };
    if (!staff) {
      const sides = await tx
        .select()
        .from(tournamentEntrants)
        .where(inArray(tournamentEntrants.id, [match.homeId, match.awayId]));
      if (!sides.some((s) => s.captainId === reporterId))
        return { ok: false as const, reason: "captain" as const };
    }
    const [updated] = await tx
      .update(tournamentMatches)
      .set({ status: "reported", reportedById: reporterId, reportedWinnerId: winnerId })
      .where(eq(tournamentMatches.id, matchId))
      .returning();
    return { ok: true as const, event, match: updated ?? match };
  });
}

export async function confirmMatch(
  db: Db,
  guildId: string,
  matchId: string,
  staffId: string,
  winnerId?: string,
) {
  return db.transaction(async (tx) => {
    const [match] = await tx
      .select()
      .from(tournamentMatches)
      .where(eq(tournamentMatches.id, matchId))
      .for("update");
    if (!match) return { ok: false as const, reason: "not_found" as const };
    const [event] = await tx
      .select()
      .from(tournaments)
      .where(and(eq(tournaments.id, match.tournamentId), eq(tournaments.guildId, guildId)))
      .for("update");
    if (!event || event.status !== "live") return { ok: false as const, reason: "closed" as const };
    const winner = winnerId ?? match.reportedWinnerId;
    if (!winner) return { ok: false as const, reason: "unreported" as const };
    const all = await tx
      .select()
      .from(tournamentMatches)
      .where(eq(tournamentMatches.tournamentId, event.id));
    const drawn = all.map((m) => ({
      round: m.round,
      slot: m.slot,
      homeId: m.homeId,
      awayId: m.awayId,
      winnerId: m.winnerId,
      status: m.status as "pending" | "reported" | "confirmed" | "bye",
    }));
    const step = applyConfirmedWinner(
      event.format as TournamentFormat,
      drawn,
      match.round,
      match.slot,
      winner,
    );
    if (!step.ok) return { ok: false as const, reason: "winner" as const };
    for (const next of step.matches) {
      const current = all.find((m) => m.round === next.round && m.slot === next.slot);
      if (!current) continue;
      await tx
        .update(tournamentMatches)
        .set({
          homeId: next.homeId,
          awayId: next.awayId,
          winnerId: next.winnerId,
          status: next.status,
          confirmedById:
            next.round === match.round && next.slot === match.slot
              ? staffId
              : current.confirmedById,
          confirmedAt:
            next.round === match.round && next.slot === match.slot
              ? new Date()
              : current.confirmedAt,
        })
        .where(eq(tournamentMatches.id, current.id));
    }
    let championUuid: string | null = null;
    if (step.championId) {
      championUuid = step.championId;
      await tx
        .update(tournaments)
        .set({ status: "done", championId: championUuid })
        .where(eq(tournaments.id, event.id));
    }
    const [fresh] = await tx.select().from(tournaments).where(eq(tournaments.id, event.id));
    return { ok: true as const, event: fresh ?? event, championId: championUuid };
  });
}

export async function cancelTournament(db: Db, guildId: string, id: string) {
  const [row] = await db
    .update(tournaments)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(tournaments.id, id),
        eq(tournaments.guildId, guildId),
        inArray(tournaments.status, ["signup", "live"]),
      ),
    )
    .returning();
  return row ?? null;
}

export async function createScrim(
  db: Db,
  input: {
    guildId: string;
    channelId: string;
    hostId: string;
    homeName: string;
    awayName: string;
    awayCaptainId: string;
    startsAt: Date;
    timezone: string;
    note: string | null;
  },
) {
  const [row] = await db
    .insert(scrims)
    .values({
      ...input,
      homeName: input.homeName.trim().slice(0, 32),
      awayName: input.awayName.trim().slice(0, 32),
      note: input.note?.trim().slice(0, 200) || null,
    })
    .returning();
  return row ?? null;
}

export async function setScrimMessage(db: Db, id: string, messageId: string) {
  await db.update(scrims).set({ messageId }).where(eq(scrims.id, id));
}

export async function getScrim(db: Db, guildId: string, id: string) {
  const [row] = await db
    .select()
    .from(scrims)
    .where(and(eq(scrims.id, id), eq(scrims.guildId, guildId)));
  return row ?? null;
}

export async function listScrims(db: Db, guildId: string, limit = 20) {
  return db
    .select()
    .from(scrims)
    .where(eq(scrims.guildId, guildId))
    .orderBy(desc(scrims.startsAt))
    .limit(limit);
}

export async function answerScrim(
  db: Db,
  guildId: string,
  id: string,
  userId: string,
  accept: boolean,
  staff: boolean,
) {
  const scrim = await getScrim(db, guildId, id);
  if (!scrim) return { ok: false as const, reason: "not_found" as const };
  if (scrim.status !== "pending") return { ok: false as const, reason: "closed" as const };
  if (!staff && scrim.awayCaptainId !== userId)
    return { ok: false as const, reason: "captain" as const };
  const [row] = await db
    .update(scrims)
    .set({ status: accept ? "accepted" : "declined" })
    .where(and(eq(scrims.id, id), eq(scrims.status, "pending")))
    .returning();
  return row
    ? { ok: true as const, scrim: row }
    : { ok: false as const, reason: "closed" as const };
}

export async function cancelScrim(db: Db, guildId: string, id: string) {
  const [row] = await db
    .update(scrims)
    .set({ status: "cancelled" })
    .where(
      and(
        eq(scrims.id, id),
        eq(scrims.guildId, guildId),
        inArray(scrims.status, ["pending", "accepted"]),
      ),
    )
    .returning();
  return row ?? null;
}
