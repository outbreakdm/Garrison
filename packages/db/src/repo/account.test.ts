import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import {
  birthdays,
  guildPlans,
  linkedAccounts,
  rankProfiles,
  rosterShares,
  supplyGrants,
  voters,
  webSessions,
} from "../schema";
import { createTestDb } from "../testing";
import {
  eraseMyData,
  exportMyData,
  forgetBirthday,
  getMyPreferences,
  listMySignIns,
  listPacksIBought,
  listPlansIPay,
  setVoteReminders,
  signInKey,
  signOutElsewhere,
  signOutOne,
} from "./account";
import { listLinks, removeLink, upsertLink } from "./barracks";
import { upsertGuild } from "./guilds";
import { pruneOperations } from "./metrics";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const ME = "100000000000000010";
const OTHER = "100000000000000020";
const as = async (role: string) => {
  await exec("RESET ROLE");
  await exec(`SET ROLE ${role}`);
};
const later = new Date(Date.now() + 86_400_000);

describe("Your account: a person's own data, as the dashboard's role", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await as("garrison_bot");
    await upsertGuild(db, { id: "11", name: "Alpha" });
    await as("postgres");
    for (const userId of [ME, OTHER]) {
      await db.insert(webSessions).values([
        { tokenHash: `${userId}-a`, userId, username: "u", expiresAt: later },
        { tokenHash: `${userId}-b`, userId, username: "u", expiresAt: later },
      ]);
      await db.insert(rosterShares).values({ guildId: "11", userId, username: "u" });
      await db.insert(rankProfiles).values({ guildId: "11", userId, details: { main: "Mage" } });
    }
    await as("garrison_web");
    for (const userId of [ME, OTHER])
      await upsertLink(db, {
        userId,
        provider: "steam",
        accountId: `steam-${userId}`,
        displayName: "Rook",
        verified: true,
        source: "discord",
        details: { hours: 12 },
      });
  });
  afterAll(() => close());

  it("signs out every other browser, and only this person's", async () => {
    await as("garrison_web");
    expect(await listMySignIns(db, ME)).toHaveLength(2);
    expect(await signOutElsewhere(db, ME, `${ME}-a`)).toBe(1);
    expect((await listMySignIns(db, ME)).map((s) => s.tokenHash)).toEqual([`${ME}-a`]);
    expect(await listMySignIns(db, OTHER)).toHaveLength(2);
  });

  it("signs out one browser by its key, never someone else's", async () => {
    const hash = (n: string) => n.repeat(64);
    await as("postgres");
    await db.insert(webSessions).values([
      { tokenHash: hash("a"), userId: ME, username: "u", expiresAt: later },
      { tokenHash: hash("b"), userId: OTHER, username: "u", expiresAt: later },
    ]);
    await as("garrison_web");
    expect(await signOutOne(db, ME, signInKey(hash("b")))).toBe(false);
    expect(await signOutOne(db, ME, "%")).toBe(false);
    expect(await signOutOne(db, ME, signInKey(hash("a")))).toBe(true);
    await as("postgres");
    const left = await db.select().from(webSessions);
    expect(left.find((s) => s.tokenHash === hash("b"))?.revokedAt).toBeNull();
    await exec(`DELETE FROM web_sessions WHERE token_hash IN ('${hash("a")}', '${hash("b")}')`);
  });

  it("keeps preferences and purchases to their owner", async () => {
    await as("postgres");
    for (const userId of [ME, OTHER]) {
      await db.insert(birthdays).values({ guildId: "11", userId, month: 5, day: 9 });
      await db.insert(voters).values({ userId, remind: true });
      await db.insert(supplyGrants).values([
        {
          guildId: "11",
          pack: "small",
          supplies: 100,
          amountCents: 499,
          boughtBy: userId,
          stripeSessionId: `cs-${userId}`,
          expiresAt: later,
        },
        {
          guildId: "11",
          pack: "vote",
          supplies: 5,
          amountCents: 0,
          boughtBy: userId,
          stripeSessionId: `vote-${userId}`,
          expiresAt: later,
        },
      ]);
    }
    // They pay for a server Garrison has left: they still see it, to cancel it.
    await db.insert(guildPlans).values({
      guildId: "11",
      plan: "pro",
      source: "stripe",
      stripeCustomerId: "cus_1",
      stripeSubscriptionId: "sub_1",
      paidBy: ME,
    });
    await exec("UPDATE guilds SET left_at = now() WHERE id = '11'");
    await as("garrison_web");
    expect(await listPlansIPay(db, ME)).toMatchObject([
      { guildId: "11", stripeCustomerId: "cus_1", stripeSubscriptionId: "sub_1" },
    ]);
    expect(await listPlansIPay(db, OTHER)).toEqual([]);
    expect(await listPacksIBought(db, ME)).toMatchObject([{ supplies: 100, amountCents: 499 }]);
    expect((await exportMyData(db, ME)).supplyPacksYouBought).toHaveLength(1);

    expect(await setVoteReminders(db, ME, false)).toBe(true);
    expect(await forgetBirthday(db, ME, "11")).toBe(true);
    expect(await getMyPreferences(db, ME)).toEqual({ birthdays: [], voteReminders: false });
    expect(await getMyPreferences(db, OTHER)).toMatchObject({
      birthdays: [{ guildId: "11", month: 5, day: 9 }],
      voteReminders: true,
    });
    await as("postgres");
    await exec("UPDATE guilds SET left_at = NULL WHERE id = '11'");
  });

  it("exports only this person's own rows", async () => {
    await as("garrison_web");
    const data = await exportMyData(db, ME);
    expect(data.linkedAccounts).toHaveLength(1);
    expect(data.linkedAccounts[0]).toMatchObject({ displayName: "Rook", details: { hours: 12 } });
    expect(data.sharedWith).toMatchObject([{ server: "Alpha", stoppedAt: null }]);
    expect(data.rankCardDetails).toMatchObject([{ details: { main: "Mage" } }]);
    expect(data.signIns).toHaveLength(2);
    expect(JSON.stringify(data)).not.toContain(OTHER);
    expect(JSON.stringify(data)).not.toContain(`${ME}-a`);
  });

  it("wipes a removed link's name and details, keeping the account ID to re-link", async () => {
    await as("garrison_web");
    const [link] = await listLinks(db, OTHER);
    await removeLink(db, OTHER, link?.id ?? "");
    expect(link).toBeDefined();
    await as("postgres");
    const rows = (await db.select().from(linkedAccounts)).filter((r) => r.userId === OTHER);
    expect(rows[0]).toMatchObject({ displayName: "", details: {}, accountId: `steam-${OTHER}` });
    expect(rows[0]?.removedAt).toBeInstanceOf(Date);
  });

  it("erases what the person controls and signs them out everywhere, nobody else", async () => {
    await as("garrison_web");
    const done = await eraseMyData(db, ME);
    expect(done).toMatchObject({ shares: 1, cards: 1 });
    expect(await listLinks(db, ME)).toHaveLength(0);
    expect(await listMySignIns(db, ME)).toHaveLength(0);
    await as("postgres");
    // Gone, not hidden: a WoW or RuneScape account ID is the character's name.
    const links = await db.select().from(linkedAccounts);
    expect(links.filter((r) => r.userId === ME)).toEqual([]);
    expect(links.filter((r) => r.userId === OTHER)).toHaveLength(1);
    const cards = await db.select().from(rankProfiles);
    expect(cards.find((c) => c.userId === ME)?.details).toEqual({});
    expect(cards.find((c) => c.userId === OTHER)?.details).toEqual({ main: "Mage" });
    const shares = await db.select().from(rosterShares);
    expect(shares.find((s) => s.userId === ME)?.removedAt).toBeInstanceOf(Date);
    expect(shares.find((s) => s.userId === OTHER)?.removedAt).toBeNull();
  });

  it("deletes sign-ins once they end, and keeps live ones", async () => {
    await as("postgres");
    await exec(
      "UPDATE web_sessions SET expires_at = now() - interval '1 minute' WHERE token_hash = '" +
        `${OTHER}-b'`,
    );
    await as("garrison_bot");
    await pruneOperations(db);
    await as("postgres");
    expect((await db.select().from(webSessions)).map((s) => s.tokenHash)).toEqual([`${OTHER}-a`]);
  });
});
