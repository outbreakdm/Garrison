import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { coinsPerDay, giveawayEntriesPerDay, starredPerDay, topSuggestions } from "./repo/charts";
import { upsertGuild } from "./repo/guilds";
import { economyLedger, giveawayEntries, giveaways, starboardPosts, suggestions } from "./schema";
import { createTestDb } from "./testing";

let db: Db;
let close: () => Promise<void>;
const now = new Date("2026-03-10T12:00:00Z");
const on = (day: string) => new Date(`2026-03-${day}T23:30:00Z`);

beforeAll(async () => {
  ({ db, close } = await createTestDb());
  for (const id of ["701", "702"]) await upsertGuild(db, { id, name: id });
});
afterAll(() => close());

describe("what the module pages chart", () => {
  it("counts giveaway entries by day, this server's only", async () => {
    const give = async (guildId: string) => {
      const [g] = await db
        .insert(giveaways)
        .values({
          guildId,
          channelId: "300000000000000001",
          prize: "Nitro",
          winners: 1,
          endsAt: on("20"),
          hostId: "1",
          hostName: "ana",
        })
        .returning();
      return g?.id ?? "";
    };
    const [mine, theirs] = [await give("701"), await give("702")];
    await db.insert(giveawayEntries).values([
      { giveawayId: mine, userId: "1", enteredAt: on("07") },
      { giveawayId: mine, userId: "2", enteredAt: on("09") },
      { giveawayId: mine, userId: "3", enteredAt: on("09") },
      { giveawayId: theirs, userId: "1", enteredAt: on("09") },
    ]);
    expect(await giveawayEntriesPerDay(db, "701", 3, now)).toEqual([0, 2, 0]);
    expect(await giveawayEntriesPerDay(db, "701", 4, now)).toEqual([1, 0, 2, 0]);
  });

  it("adds up coins earned and spent, without gifts and payments", async () => {
    const row = (day: string, source: string, amount: number) => ({
      guildId: "701",
      userId: "1",
      source,
      amount,
      balanceAfter: 0,
      at: on(day),
    });
    await db
      .insert(economyLedger)
      .values(
        [
          row("08", "chat", 40),
          row("08", "daily", 100),
          row("08", "give", 5000),
          row("08", "pay_in", 30),
          row("08", "buy", -90),
          row("09", "buy", -50),
          row("09", "refund", 50),
          row("10", "refund", 90),
        ].map((r) => ({ ...r, at: r.at > now ? now : r.at })),
      );
    expect(await coinsPerDay(db, "701", 3, now)).toEqual([
      { earned: 140, spent: 90 },
      { earned: 0, spent: 0 },
      { earned: 0, spent: 0 },
    ]);
    expect(await coinsPerDay(db, "702", 1, now)).toEqual([{ earned: 0, spent: 0 }]);
  });

  it("counts starred messages by day with their stars", async () => {
    const post = (messageId: string, day: string, stars: number) => ({
      guildId: "701",
      messageId,
      channelId: "3",
      authorId: "1",
      stars,
      createdAt: on(day),
    });
    await db.insert(starboardPosts).values([post("1", "09", 5), post("2", "09", 3)]);
    expect(await starredPerDay(db, "701", 2, now)).toEqual([
      { posts: 2, stars: 8 },
      { posts: 0, stars: 0 },
    ]);
  });

  it("lists the most wanted ideas still open, skipping decided and unvoted ones", async () => {
    const idea = (number: number, status: string, up: number, down: number) => ({
      guildId: "701",
      number,
      authorId: "1",
      authorName: "ana",
      text: `Idea ${number}`,
      status,
      up,
      down,
    });
    await db
      .insert(suggestions)
      .values([
        idea(1, "open", 4, 1),
        idea(2, "planned", 9, 0),
        idea(3, "done", 20, 0),
        idea(4, "open", 0, 0),
        idea(5, "open", 4, 0),
      ]);
    expect((await topSuggestions(db, "701")).map((s) => s.number)).toEqual([2, 5, 1]);
    expect(await topSuggestions(db, "702")).toEqual([]);
  });
});
