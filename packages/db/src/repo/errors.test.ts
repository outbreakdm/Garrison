import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { errorFingerprint, newRefCode } from "../staff";
import { createTestDb } from "../testing";
import {
  errorsPerHour,
  getErrorsByCode,
  listErrorGroups,
  listErrors,
  recordErrors,
} from "./errors";
import { pruneOperations } from "./metrics";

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
const G = "200000000000000106";

const event = (over: Partial<Parameters<typeof recordErrors>[1][number]> = {}) => {
  const message = over.message ?? "Missing Permissions";
  const context = over.context ?? "/ban";
  return {
    code: newRefCode(),
    source: "bot",
    level: "error",
    message,
    context,
    fingerprint: errorFingerprint(over.source ?? "bot", context, message),
    guildId: G,
    userId: "300000000000000001",
    ...over,
  };
};

describe("error log (migration 0106)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
  });
  afterAll(() => close());

  it("the bot adds its own errors and can't read, edit or delete any", async () => {
    await as("garrison_bot");
    expect(await recordErrors(db, [event(), event({ code: "AAAAAA" })])).toBe(true);
    // Not as the dashboard, and never read back.
    expect(await recordErrors(db, [event({ source: "web" })])).toBe(false);
    expect(await refused(exec("SELECT * FROM error_events"))).toMatch(/permission denied/);
    expect(await refused(exec("DELETE FROM error_events"))).toMatch(/permission denied/);
    expect(await refused(exec("UPDATE error_events SET message = 'x'"))).toMatch(
      /permission denied/,
    );
  });

  it("the dashboard adds its own, reads all of them, and edits none", async () => {
    await as("garrison_web");
    expect(
      await recordErrors(db, [
        event({ source: "web", code: "1234567890", context: "/servers/[guildId]" }),
      ]),
    ).toBe(true);
    expect(await recordErrors(db, [event({ source: "bot" })])).toBe(false);
    expect(await refused(exec("DELETE FROM error_events"))).toMatch(/permission denied/);

    const since = new Date(Date.now() - 3_600_000);
    const groups = await listErrorGroups(db, { since });
    expect(groups).toHaveLength(2);
    const ban = groups.find((g) => g.context === "/ban");
    expect(ban).toMatchObject({ count: 2, servers: 1, users: 1, source: "bot" });
    expect(ban?.lastCode).toBe("AAAAAA");
    // The newest by time, whatever order the rows were written in.
    await as("postgres");
    await exec(
      "UPDATE error_events SET created_at = now() + interval '1 minute' WHERE context = '/ban' AND source = 'bot' AND code <> 'AAAAAA'",
    );
    await as("garrison_web");
    const again = await listErrorGroups(db, { since });
    expect(again.find((g) => g.context === "/ban")?.lastCode).not.toBe("AAAAAA");
    expect(await listErrorGroups(db, { since, source: "web" })).toHaveLength(1);
    expect(await listErrors(db, { since, guildId: G })).toHaveLength(3);
    expect((await getErrorsByCode(db, "AAAAAA"))[0]?.message).toBe("Missing Permissions");
    expect((await errorsPerHour(db, 2)).reduce((n, h) => n + h.errors, 0)).toBe(3);
  });

  it("operations_prune removes errors older than 30 days", async () => {
    await as("postgres");
    await exec(
      `INSERT INTO error_events (code, source, level, message, fingerprint, created_at) VALUES
        ('OLDOLD', 'bot', 'warn', 'old', 'f', now() - interval '31 days')`,
    );
    await as("garrison_bot");
    expect(await pruneOperations(db)).toBe(1);
    await as("garrison_web");
    expect(await getErrorsByCode(db, "OLDOLD")).toHaveLength(0);
    expect(await getErrorsByCode(db, "AAAAAA")).toHaveLength(1);
  });
});
