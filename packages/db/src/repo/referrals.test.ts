import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import { cleanRef, recordReferral, referralSummary } from "./referrals";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const as = async (role: string) => {
  await exec("RESET ROLE");
  await exec(`SET ROLE ${role}`);
};
const refused = (q: PromiseLike<unknown>) =>
  Promise.resolve(q).then(
    () => "",
    (e: Error & { cause?: Error }) => `${e.message} ${e.cause?.message ?? ""}`,
  );

describe("marketing links (migration 0113)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
  });
  afterAll(async () => {
    await close();
  });

  it("keeps refs to lower case letters, digits and dashes", () => {
    expect(cleanRef(" TikTok ")).toBe("tiktok");
    expect(cleanRef("reddit-mods")).toBe("reddit-mods");
    expect(cleanRef("-x")).toBeNull();
    expect(cleanRef("a b")).toBeNull();
    expect(cleanRef("x".repeat(41))).toBeNull();
    expect(cleanRef(["tiktok"])).toBeNull();
    expect(cleanRef(undefined)).toBeNull();
  });

  it("counts visits and clicks, and credits a server to the add click just before it", async () => {
    await as("garrison_web");
    expect(await recordReferral(db, "tiktok", "visit")).toBeNull();
    expect(await recordReferral(db, "tiktok", "visit")).toBeNull();
    expect(await recordReferral(db, "Not a ref!", "visit")).toBeNull();
    await exec("RESET ROLE");
    // Clicks at fixed times, then servers joining after them.
    await exec(`INSERT INTO referral_events (ref, kind, at) VALUES
      ('tiktok', 'add', now() - interval '3 hours'),
      ('reddit-mods', 'add', now() - interval '2 hours 10 minutes'),
      ('direct', 'add', now() - interval '2 hours 5 minutes'),
      ('tiktok', 'add', now() - interval '20 days')`);
    await exec(`INSERT INTO guilds (id, name, joined_at) VALUES
      ('100', 'From TikTok', now() - interval '2 hours 50 minutes'),
      ('101', 'Latest click wins', now() - interval '2 hours'),
      ('102', 'Too late to credit', now() - interval '1 hour'),
      ('103', 'Before the window', now() - interval '10 days')`);
    await as("garrison_web");
    const rows = await referralSummary(db, new Date(Date.now() - 7 * 86_400_000));
    expect(rows).toEqual([
      { ref: "tiktok", visits: 2, adds: 1, servers: 1 },
      { ref: "direct", visits: 0, adds: 1, servers: 1 },
      { ref: "reddit-mods", visits: 0, adds: 1, servers: 0 },
    ]);
    await exec("RESET ROLE");
  });

  it("lets the dashboard only insert and read, and keeps the bot out", async () => {
    await as("garrison_web");
    expect(await refused(db.execute("DELETE FROM referral_events"))).toMatch(/permission denied/);
    expect(await refused(db.execute("UPDATE referral_events SET ref = 'x'"))).toMatch(
      /permission denied/,
    );
    await as("garrison_bot");
    expect(await refused(db.execute("SELECT * FROM referral_events"))).toMatch(/permission denied/);
    await exec("RESET ROLE");
    expect(
      await refused(
        db.execute("INSERT INTO referral_events (ref, kind) VALUES ('Bad Ref', 'add')"),
      ),
    ).toMatch(/referral_events_ref/);
  });
});
