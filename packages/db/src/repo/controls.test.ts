import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import {
  getNotice,
  listBlocks,
  listSwitches,
  staffSetBlock,
  staffSetNotice,
  staffSetSwitch,
} from "./controls";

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
const STAFF = "300000000000000110";
const USER = "300000000000000111";
const G = "200000000000000110";

describe("staff controls (migration 0110)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await exec(`INSERT INTO platform_staff (user_id) VALUES ('${STAFF}')`);
  });
  afterAll(() => close());

  it("only staff pause an area, for everyone or one server, and resume it", async () => {
    await as("garrison_web");
    await staffSetSwitch(db, STAFF, "ai", "", true, "Claude API outage");
    await staffSetSwitch(db, STAFF, "economy", G, true, "Exploit report");
    expect(await refused(staffSetSwitch(db, USER, "ai", "", true, "x"))).toMatch(/not staff/);
    expect(await refused(staffSetSwitch(db, STAFF, "ai", "", true, " "))).toMatch(/say why/);
    expect(await refused(staffSetSwitch(db, STAFF, "AI;", "", true, "x"))).toMatch(/bad area/);
    expect(await refused(exec("DELETE FROM platform_switches"))).toMatch(/permission denied/);
    expect((await listSwitches(db)).map((s) => `${s.area}:${s.guildId}`)).toEqual([
      "ai:",
      `economy:${G}`,
    ]);
    await staffSetSwitch(db, STAFF, "ai", "", false, "");
    await as("garrison_bot");
    expect((await listSwitches(db)).map((s) => s.area)).toEqual(["economy"]);
  });

  it("the banner is one row, shown until its time, taken down by an empty message", async () => {
    await as("garrison_web");
    await staffSetNotice(db, STAFF, "Alerts are delayed", "warn", null);
    expect(await getNotice(db)).toMatchObject({ message: "Alerts are delayed", tone: "warn" });
    await staffSetNotice(db, STAFF, "Short one", "info", new Date(Date.now() - 1000));
    expect(await getNotice(db)).toBeNull();
    await staffSetNotice(db, STAFF, "Back", "info", new Date(Date.now() + 60_000));
    expect((await getNotice(db))?.message).toBe("Back");
    await staffSetNotice(db, STAFF, "", "info", null);
    expect(await getNotice(db)).toBeNull();
    expect(await refused(staffSetNotice(db, USER, "Hi", "info", null))).toMatch(/not staff/);
  });

  it("blocks servers and people, never staff, and the bot can read but not change them", async () => {
    await as("garrison_web");
    await staffSetBlock(db, STAFF, "guild", G, true, "Spam server");
    await staffSetBlock(db, STAFF, "user", USER, true, "Abusing /qm");
    expect(await refused(staffSetBlock(db, STAFF, "user", STAFF, true, "x"))).toMatch(/is staff/);
    expect(await refused(staffSetBlock(db, STAFF, "user", "abc", true, "x"))).toMatch(/bad kind/);
    expect(await refused(staffSetBlock(db, USER, "user", G, true, "x"))).toMatch(/not staff/);
    await as("garrison_bot");
    expect((await listBlocks(db)).map((b) => b.kind).sort()).toEqual(["guild", "user"]);
    expect(await refused(exec(`DELETE FROM platform_blocks`))).toMatch(/permission denied/);
    await as("garrison_web");
    await staffSetBlock(db, STAFF, "user", USER, false, "");
    expect((await listBlocks(db)).map((b) => b.kind)).toEqual(["guild"]);
  });
});
