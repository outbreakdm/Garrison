import { and, desc, eq, gt, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { utcMonthStart } from "../ai-usage";
import type { Db } from "../client";
import { type BotVote, botVotes, supplyGrants, type Voter, voters } from "../schema";
import {
  type IncomingVote,
  VOTE_REMIND_WINDOW_MS,
  VOTE_REWARD_WINDOW_MS,
  type VoteSite,
} from "../votes";

/** Votes for Garrison on bot lists (votes.ts). See schema.ts botVotes. */

/** Record a vote from a webhook. False when it was already recorded (a webhook sent twice). */
export async function recordVote(db: Db, vote: IncomingVote): Promise<boolean> {
  const rows = await db
    .insert(botVotes)
    .values({
      site: vote.site,
      voteKey: vote.voteKey,
      userId: vote.userId,
      guildId: vote.guildId,
      weight: vote.weight,
      votedAt: vote.votedAt,
      expiresAt: vote.expiresAt,
    })
    .onConflictDoNothing({ target: [botVotes.site, botVotes.voteKey] })
    .returning({ id: botVotes.id });
  return rows.length > 0;
}

/** Votes the bot hasn't handled yet, oldest first, with the voter's choices. */
export async function pendingVotes(
  db: Db,
  limit = 100,
): Promise<{ vote: BotVote; voter: Voter | null }[]> {
  const rows = await db
    .select({ vote: botVotes, voter: voters })
    .from(botVotes)
    .leftJoin(voters, eq(voters.userId, botVotes.userId))
    .where(isNull(botVotes.rewardedAt))
    .orderBy(botVotes.votedAt)
    .limit(limit);
  return rows;
}

/**
 * Claim a vote for handling: to be paid `amount` in `guildId`, or nothing (null). False when
 * it was already handled, so a vote is never paid twice. Claimed before paying.
 */
export async function markVoteHandled(
  db: Db,
  id: number,
  paid: { guildId: string; amount: number } | null,
  now = new Date(),
): Promise<boolean> {
  const rows = await db
    .update(botVotes)
    .set({
      rewardedAt: now,
      rewardGuildId: paid?.guildId ?? null,
      rewardAmount: paid?.amount ?? null,
    })
    .where(and(eq(botVotes.id, id), isNull(botVotes.rewardedAt)))
    .returning({ id: botVotes.id });
  return rows.length > 0;
}

/**
 * Give the server a vote was claimed for its AI assistant supplies (after markVoteHandled).
 * The database decides how many: 10, less near the month's cap of 100, once per vote.
 * Returns how many were given.
 */
export async function grantVoteSupplies(db: Db, voteId: number, guildId: string) {
  const rows = await db.execute<{ n: number }>(
    sql`select public.grant_vote_supplies(${voteId}::bigint, ${guildId}) as n`,
  );
  const first = (Array.isArray(rows) ? rows[0] : (rows as { rows: { n: number }[] }).rows[0]) as
    | { n: number }
    | undefined;
  return Number(first?.n ?? 0);
}

/** Supplies votes gave a server this UTC month, against the monthly cap. */
export async function voteSuppliesThisMonth(db: Db, guildId: string, now = new Date()) {
  const [row] = await db
    .select({ n: sql<number>`coalesce(sum(${supplyGrants.supplies}), 0)::int` })
    .from(supplyGrants)
    .where(
      and(
        eq(supplyGrants.guildId, guildId),
        eq(supplyGrants.pack, "vote"),
        gte(supplyGrants.createdAt, utcMonthStart(now)),
      ),
    );
  return Number(row?.n ?? 0);
}

/** Whether a vote is too old to pay (the bot was down for a long time). */
export const voteTooOld = (vote: BotVote, now = new Date()) =>
  now.getTime() - vote.votedAt.getTime() > VOTE_REWARD_WINDOW_MS;

/** A member's latest vote on each list, for /vote. */
export async function latestVotes(
  db: Db,
  userId: string,
): Promise<Partial<Record<VoteSite, BotVote>>> {
  const rows = await db
    .selectDistinctOn([botVotes.site])
    .from(botVotes)
    .where(eq(botVotes.userId, userId))
    .orderBy(botVotes.site, desc(botVotes.votedAt));
  const out: Partial<Record<VoteSite, BotVote>> = {};
  for (const row of rows) out[row.site as VoteSite] = row;
  return out;
}

export async function getVoter(db: Db, userId: string): Promise<Voter | null> {
  const [row] = await db.select().from(voters).where(eq(voters.userId, userId));
  return row ?? null;
}

/** Remember where a member opened /vote (and, when given, their reminder choice). */
export async function touchVoter(
  db: Db,
  userId: string,
  change: { guildId?: string; remind?: boolean },
  now = new Date(),
): Promise<Voter> {
  const set: Partial<typeof voters.$inferInsert> = { updatedAt: now };
  if (change.guildId) {
    set.guildId = change.guildId;
    set.guildAt = now;
  }
  if (change.remind !== undefined) set.remind = change.remind;
  const [row] = await db
    .insert(voters)
    .values({ userId, remind: change.remind ?? false, ...set })
    .onConflictDoUpdate({ target: voters.userId, set })
    .returning();
  return row as Voter;
}

/**
 * Votes whose wait is over and whose voter asked to be reminded: the latest vote on that list
 * only, not reminded yet, and not long past (nobody gets a reminder for last week's vote).
 */
export async function dueVoteReminders(db: Db, now = new Date(), limit = 50): Promise<BotVote[]> {
  return db
    .select({ vote: botVotes })
    .from(botVotes)
    .innerJoin(voters, eq(voters.userId, botVotes.userId))
    .where(
      and(
        isNull(botVotes.remindedAt),
        lte(botVotes.expiresAt, now),
        gt(botVotes.expiresAt, new Date(now.getTime() - VOTE_REMIND_WINDOW_MS)),
        eq(voters.remind, true),
        sql`NOT EXISTS (SELECT 1 FROM bot_votes newer WHERE newer.user_id = ${botVotes.userId} AND newer.site = ${botVotes.site} AND newer.voted_at > ${botVotes.votedAt})`,
      ),
    )
    .orderBy(botVotes.expiresAt)
    .limit(limit)
    .then((rows) => rows.map((r) => r.vote));
}

export async function markVotesReminded(db: Db, ids: number[], now = new Date()) {
  if (!ids.length) return;
  await db.update(botVotes).set({ remindedAt: now }).where(inArray(botVotes.id, ids));
}
