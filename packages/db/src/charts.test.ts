import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import {
  applicationCounts,
  applicationsPerDay,
  casesByDay,
  caseTotals,
  coinsPerDay,
  giveawayEntriesPerDay,
  ledgerByDay,
  memberMessagesPerDay,
  raidFill,
  starredPerDay,
  topSuggestions,
} from "./repo/charts";
import { upsertGuild } from "./repo/guilds";
import { searchLedger } from "./repo/ledger";
import {
  applications,
  economyLedger,
  giveawayEntries,
  giveaways,
  ledgerEvents,
  memberActivityDaily,
  modCases,
  opsEvents,
  opsSignups,
  starboardPosts,
  suggestions,
} from "./schema";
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
    // A member's own page: only theirs.
    expect(await coinsPerDay(db, "701", 1, now, "nobody")).toEqual([{ earned: 0, spent: 0 }]);
    expect(await coinsPerDay(db, "702", 1, now)).toEqual([{ earned: 0, spent: 0 }]);
  });

  it("counts one member's own messages by day, nobody else's", async () => {
    const day = (guildId: string, userId: string, d: string, messages: number) => ({
      guildId,
      userId,
      day: on(d).toISOString().slice(0, 10),
      messages,
    });
    await db
      .insert(memberActivityDaily)
      .values([
        day("701", "5", "09", 4),
        day("701", "5", "10", 7),
        day("701", "6", "10", 90),
        day("702", "5", "10", 30),
      ]);
    const now = on("10");
    expect(await memberMessagesPerDay(db, "701", "5", 3, now)).toEqual([0, 4, 7]);
    expect(await memberMessagesPerDay(db, "701", "7", 2, now)).toEqual([0, 0]);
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

  it("counts cases by day and action, this server's only", async () => {
    const add = (guildId: string, caseNumber: number, day: string, action: "warn" | "ban") => ({
      guildId,
      caseNumber,
      action,
      moderatorId: "1",
      moderatorTag: "ana",
      createdAt: on(day),
    });
    await db
      .insert(modCases)
      .values([
        add("701", 1, "06", "ban"),
        add("701", 2, "09", "warn"),
        add("701", 3, "09", "warn"),
        add("701", 4, "09", "ban"),
        add("702", 1, "09", "warn"),
      ]);
    expect(await casesByDay(db, "701", 3, now)).toEqual([{}, { warn: 2, ban: 1 }, {}]);
    expect(await caseTotals(db, "701")).toEqual({ warn: 2, ban: 2 });
  });

  it("counts log events by day and type, and filters them", async () => {
    const add = (
      type: string,
      day: string,
      more: { actorId?: string; channelId?: string } = {},
    ) => ({
      guildId: "701",
      type,
      summary: type,
      createdAt: on(day),
      ...more,
    });
    await db
      .insert(ledgerEvents)
      .values([
        add("member_join", "07"),
        add("message_delete", "08", { actorId: "5", channelId: "9" }),
        add("message_edit", "09", { actorId: "5" }),
        add("message_edit", "09", { actorId: "6", channelId: "9" }),
      ]);
    expect(await ledgerByDay(db, "701", 3, now)).toEqual([
      { message_delete: 1 },
      { message_edit: 2 },
      {},
    ]);
    const types = async (q: object) =>
      (await searchLedger(db, { guildId: "701", ...q })).map((e) => e.type);
    expect(await types({ channelId: "9" })).toEqual(["message_edit", "message_delete"]);
    expect(await types({ actorId: "5", type: ["message_edit"] })).toEqual(["message_edit"]);
    expect(
      await types({ from: new Date("2026-03-08T00:00:00Z"), to: new Date("2026-03-09T00:00:00Z") }),
    ).toEqual(["message_delete"]);
  });

  it("counts who has a spot in each raid, oldest first, without canceled ones", async () => {
    const raid = async (over: Partial<typeof opsEvents.$inferInsert>) => {
      const [e] = await db
        .insert(opsEvents)
        .values({
          guildId: "701",
          channelId: "300000000000000001",
          hostId: "1",
          title: "Molten Core",
          slots: [
            { name: "Tank", count: 2 },
            { name: "DPS", count: 3 },
          ],
          startsAt: on("12"),
          timezone: "UTC",
          ...over,
        })
        .returning();
      return e?.id ?? "";
    };
    const simple = await raid({});
    const organized = await raid({ style: "organized", startsAt: on("11"), title: "Onyxia" });
    await raid({ status: "cancelled", startsAt: on("13") });
    await raid({ guildId: "702" });
    await db.insert(opsSignups).values([
      { eventId: simple, userId: "1", role: "Tank" },
      { eventId: simple, userId: "2", role: "Tank", bench: true },
      { eventId: simple, userId: "3", role: "DPS", leftAt: on("10") },
      { eventId: organized, userId: "1", role: "Tank", availability: "coming" },
      { eventId: organized, userId: "2", role: "DPS", availability: "late", bench: true },
      { eventId: organized, userId: "3", role: "DPS", availability: "tentative" },
      { eventId: organized, userId: "4", role: "", availability: "cant", bench: true },
    ]);
    const fill = await raidFill(db, "701", 5);
    expect(fill.map((r) => [r.title, r.signed, r.spots])).toEqual([
      ["Onyxia", 2, 5],
      ["Molten Core", 1, 5],
    ]);
    expect(await raidFill(db, "701", 1)).toHaveLength(1);
  });

  it("counts applications by day and by where they stand", async () => {
    const apply = (day: string, status: string, guildId = "701") => ({
      guildId,
      formId: "raidteam",
      formName: "Raid team",
      userId: "1",
      username: "ana",
      answers: [],
      status,
      createdAt: on(day),
    });
    await db
      .insert(applications)
      .values([
        apply("01", "accepted"),
        apply("07", "declined"),
        apply("09", "waiting"),
        apply("09", "accepted"),
        apply("09", "waiting", "702"),
      ]);
    expect(await applicationsPerDay(db, "701", 4, now)).toEqual([1, 0, 2, 0]);
    // Every one on record, not only the charted days.
    expect(await applicationCounts(db, "701")).toEqual({ waiting: 1, accepted: 2, declined: 1 });
    expect(await applicationCounts(db, "703")).toEqual({ waiting: 0, accepted: 0, declined: 0 });
  });
});
