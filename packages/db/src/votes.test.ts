import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { checkEconomy, DEFAULT_ECONOMY, readEconomy } from "./economy";
import { entitlements } from "./plans";
import { eraseMyData, exportMyData } from "./repo/account";
import { aiAllowance, listSupplyPacks } from "./repo/ai-usage";
import { adjustBalance, getWallet } from "./repo/economy";
import { upsertGuild } from "./repo/guilds";
import {
  dueVoteReminders,
  getVoter,
  grantVoteSupplies,
  latestVotes,
  markVoteHandled,
  markVotesReminded,
  pendingVotes,
  recordVote,
  touchVoter,
  voteSuppliesThisMonth,
} from "./repo/votes";
import { createTestDb } from "./testing";
import { parseDblVote, parseTopggVote, VOTE_COOLDOWN_MS, voteGuild, voteLinks } from "./votes";

const U = "100000000000000001";
const G = "200000000000000001";
const now = new Date("2026-11-28T12:00:00Z");

describe("vote webhooks and links", () => {
  it("reads Top.gg v1 and v0 bodies, and nothing else", () => {
    const v1 = parseTopggVote(
      {
        type: "vote.create",
        data: {
          id: "vote_123",
          weight: 2,
          created_at: "2026-11-28T11:59:00Z",
          expires_at: "2026-11-28T23:59:00Z",
          user: { platform_id: U },
          query: { guild: G },
        },
      },
      now,
    );
    expect(v1).toMatchObject({
      site: "topgg",
      voteKey: "vote_123",
      userId: U,
      guildId: G,
      weight: 2,
    });
    expect(v1?.expiresAt.toISOString()).toBe("2026-11-28T23:59:00.000Z");

    const v0 = parseTopggVote(
      { bot: "1", user: U, type: "upvote", isWeekend: false, query: `?guild=${G}&x=1` },
      now,
    );
    expect(v0).toMatchObject({ site: "topgg", userId: U, guildId: G, weight: 1 });
    expect(v0?.expiresAt.getTime()).toBe(now.getTime() + VOTE_COOLDOWN_MS);

    // Tests, bad IDs and a guild that isn't a snowflake.
    expect(parseTopggVote({ bot: "1", user: U, type: "test" }, now)).toBeNull();
    expect(
      parseTopggVote({ type: "vote.create", data: { id: "x", user: { platform_id: "abc" } } }, now),
    ).toBeNull();
    expect(
      parseTopggVote({ type: "upvote", user: U, query: "?guild=@everyone" }, now)?.guildId,
    ).toBeNull();
    expect(parseTopggVote(null, now)).toBeNull();

    expect(parseDblVote({ id: U, username: "rook", admin: false }, now)).toMatchObject({
      site: "dbl",
      userId: U,
      guildId: null,
    });
    expect(parseDblVote({ id: "nope" }, now)).toBeNull();
  });

  it("counts a vote where its link said, or where /vote was opened just before", () => {
    const at = now;
    expect(voteGuild({ guildId: G, votedAt: at }, null)).toBe(G);
    const opened = { guildId: "300000000000000001", guildAt: new Date(at.getTime() - 30 * 60_000) };
    expect(voteGuild({ guildId: null, votedAt: at }, opened)).toBe(opened.guildId);
    const stale = { ...opened, guildAt: new Date(at.getTime() - 3 * 3_600_000) };
    expect(voteGuild({ guildId: null, votedAt: at }, stale)).toBeNull();
    expect(voteGuild({ guildId: null, votedAt: at }, null)).toBeNull();
  });

  it("links each list that has a key, with the server for Top.gg", () => {
    expect(voteLinks({ appId: "42", guildId: G, topgg: true, dbl: true })).toEqual([
      { site: "topgg", url: `https://top.gg/bot/42/vote?guild=${G}` },
      { site: "dbl", url: "https://discordbotlist.com/bots/42/upvote" },
    ]);
    expect(voteLinks({ appId: "42", dbl: true, dblSlug: "garrison" })[0]?.url).toBe(
      "https://discordbotlist.com/bots/garrison/upvote",
    );
    expect(voteLinks({ appId: "42" })).toEqual([]);
  });

  it("keeps a vote reward in the economy settings", () => {
    expect(readEconomy({}).earn.vote).toEqual({ on: true, amount: 100 });
    const before = DEFAULT_ECONOMY;
    const raw = {
      ...before,
      enabled: true,
      earn: { ...before.earn, vote: { on: true, amount: 250 } },
    };
    const ok = checkEconomy(raw, entitlements("free"), before);
    expect(ok.ok && ok.value.earn.vote).toEqual({ on: true, amount: 250 });
    const bad = checkEconomy(
      { ...raw, earn: { ...raw.earn, vote: { on: true, amount: -1 } } },
      entitlements("free"),
      before,
    );
    expect(bad.ok).toBe(false);
  });
});

describe("vote storage, under each role's grants", () => {
  let db: Db;
  let exec: (sql: string) => Promise<unknown>;
  let close: () => Promise<void>;
  const as = async (role: "garrison_bot" | "garrison_web") => {
    await exec("RESET ROLE");
    await exec(`SET ROLE ${role}`);
  };

  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await as("garrison_bot");
    await upsertGuild(db, { id: G, name: "Iron Vanguard" });
  });
  afterAll(async () => {
    await exec("RESET ROLE");
    await close();
  });

  it("records once, pays once, reminds once, and erases", async () => {
    const votedAt = new Date(Date.now() - 13 * 3_600_000);
    const vote = {
      site: "topgg" as const,
      voteKey: "vote_1",
      userId: U,
      guildId: G,
      weight: 2 as const,
      votedAt,
      expiresAt: new Date(votedAt.getTime() + VOTE_COOLDOWN_MS),
    };
    // The dashboard records it; the same webhook again changes nothing.
    await as("garrison_web");
    expect(await recordVote(db, vote)).toBe(true);
    expect(await recordVote(db, vote)).toBe(false);
    await expect(exec("UPDATE bot_votes SET rewarded_at = now()")).rejects.toThrow();

    // The bot claims it, pays it, and can't claim it twice.
    await as("garrison_bot");
    await touchVoter(db, U, { guildId: G });
    const pending = await pendingVotes(db);
    expect(pending).toHaveLength(1);
    const row = pending[0]?.vote;
    if (!row) throw new Error("no vote");
    expect(await markVoteHandled(db, row.id, { guildId: G, amount: 200 })).toBe(true);
    expect(await markVoteHandled(db, row.id, { guildId: G, amount: 200 })).toBe(false);
    const paid = await adjustBalance(db, { guildId: G, userId: U, amount: 200, source: "vote" });
    expect(paid).toEqual({ ok: true, balance: 200 });
    expect((await getWallet(db, G, U)).balance).toBe(200);
    expect(await pendingVotes(db)).toHaveLength(0);
    await expect(
      exec(
        "INSERT INTO bot_votes (site, vote_key, user_id, expires_at) VALUES ('dbl', 'x', '1', now())",
      ),
    ).rejects.toThrow();

    // Reminders only for those who asked, and only the latest vote, once.
    expect(await dueVoteReminders(db)).toHaveLength(0);
    await touchVoter(db, U, { remind: true });
    expect((await getVoter(db, U))?.remind).toBe(true);
    const due = await dueVoteReminders(db);
    expect(due.map((v) => v.voteKey)).toEqual(["vote_1"]);
    await markVotesReminded(
      db,
      due.map((v) => v.id),
    );
    expect(await dueVoteReminders(db)).toHaveLength(0);
    expect((await latestVotes(db, U)).topgg?.voteKey).toBe("vote_1");

    // Download and Erase your data, as the dashboard.
    await as("garrison_web");
    const mine = await exportMyData(db, U);
    expect(mine.votesForGarrison).toHaveLength(1);
    expect(mine.voteReminders).toMatchObject({ reminders: true, lastVoteServer: G });
    const erased = await eraseMyData(db, U);
    expect(erased.votes).toBe(1);
    await as("garrison_bot");
    expect(await getVoter(db, U)).toBeNull();
    expect(await latestVotes(db, U)).toEqual({});
  });

  it("gives the server 10 supplies a vote, once, up to 100 a month", async () => {
    const S = "200000000000000002";
    await as("garrison_bot");
    await upsertGuild(db, { id: S, name: "Second Squad" });
    const claim = async (n: number) => {
      await as("garrison_web");
      const at = new Date();
      await recordVote(db, {
        site: "topgg",
        voteKey: `supply_${n}`,
        userId: `30000000000000000${n % 10}`,
        guildId: S,
        weight: 1,
        votedAt: at,
        expiresAt: new Date(at.getTime() + VOTE_COOLDOWN_MS),
      });
      await as("garrison_bot");
      const vote = (await pendingVotes(db)).find((p) => p.vote.voteKey === `supply_${n}`)?.vote;
      if (!vote) throw new Error("no vote");
      return vote.id;
    };

    // Not before the bot claims the vote for that server, and only for that server.
    const first = await claim(1);
    expect(await grantVoteSupplies(db, first, S)).toBe(0);
    await markVoteHandled(db, first, { guildId: S, amount: 0 });
    expect(await grantVoteSupplies(db, first, G)).toBe(0);
    expect(await grantVoteSupplies(db, first, S)).toBe(10);
    expect(await grantVoteSupplies(db, first, S)).toBe(0);

    // The bot can't grant supplies any other way.
    await expect(
      exec(
        `INSERT INTO supply_grants (guild_id, pack, supplies, amount_cents, stripe_session_id, expires_at) VALUES ('${S}', 'vote', 999, 0, 'x', now() + interval '1 day')`,
      ),
    ).rejects.toThrow();

    // Up to 100 a month: the eleventh vote gives nothing.
    for (let n = 2; n <= 11; n++) {
      const id = await claim(n);
      await markVoteHandled(db, id, { guildId: S, amount: 0 });
      expect(await grantVoteSupplies(db, id, S)).toBe(n <= 10 ? 10 : 0);
    }
    expect(await voteSuppliesThisMonth(db, S)).toBe(100);

    // Spent after the monthly pool, like a pack; not listed with bought packs.
    const allowance = await aiAllowance(db, S, "300000000000000001");
    expect(allowance.packLeft).toBe(100);
    expect(allowance.suppliesLeft).toBe(allowance.poolLeft + 100);
    await as("garrison_web");
    expect(await listSupplyPacks(db, S)).toEqual([]);
  });
});
