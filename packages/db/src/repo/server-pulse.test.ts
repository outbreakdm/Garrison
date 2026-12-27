import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { guildActivityDaily, guildPlans, lockdowns } from "../schema";
import { createTestDb } from "../testing";
import { upsertGuild } from "./guilds";
import { listServerPulse } from "./web";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const NOW = new Date("2026-12-26T10:00:00Z");

describe("the server list's pulse", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    for (const [id, name] of [
      ["1", "Alpha"],
      ["2", "Bravo"],
      ["3", "Not asked for"],
    ] as const)
      await upsertGuild(db, { id, name });
    await db.insert(guildPlans).values({ guildId: "2", plan: "pro", source: "comp" });
    await db.insert(guildActivityDaily).values([
      { guildId: "1", day: "2026-12-26", messages: 5 },
      { guildId: "1", day: "2026-12-13", messages: 7 },
      { guildId: "1", day: "2026-12-12", messages: 99 },
      { guildId: "3", day: "2026-12-26", messages: 50 },
    ]);
    const lock = { source: "manual" as const, startedById: "9" };
    await db.insert(lockdowns).values([
      { ...lock, guildId: "2" },
      { ...lock, guildId: "1", endedAt: NOW },
    ]);
    await exec("SET ROLE garrison_web");
  });
  afterAll(() => close());

  it("gives each server its plan, 14 days of messages and whether it's locked down", async () => {
    const pulse = await listServerPulse(db, ["1", "2"], NOW);
    expect([...pulse.keys()]).toEqual(["1", "2"]);
    const alpha = pulse.get("1");
    expect(alpha).toMatchObject({ plan: "free", lockedDown: false });
    expect(alpha?.messages).toEqual([7, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 5]);
    expect(pulse.get("2")).toMatchObject({ plan: "pro", lockedDown: true });
    expect(pulse.get("2")?.messages.every((n) => n === 0)).toBe(true);
  });

  it("asks nothing for nobody", async () => {
    expect((await listServerPulse(db, [])).size).toBe(0);
  });
});
