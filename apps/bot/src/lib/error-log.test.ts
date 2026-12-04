import { describe, expect, it } from "vitest";
import { ErrorLog } from "./error-log.js";

const G = "200000000000000106";
const U = "300000000000000001";

describe("the bot's error log", () => {
  it("keeps the server, user, context and a redacted detail, under the given reference", () => {
    const log = new ErrorLog("abc123");
    const code = log.capture("error", "Interaction failed", {
      ref: "K7QX2M",
      guildId: G,
      userId: U,
      kind: "/ban",
      token: "secret",
      error: new Error("Missing Permissions"),
    });
    expect(code).toBe("K7QX2M");
    const rows = (log as unknown as { buffer: Record<string, unknown>[] }).buffer;
    expect(rows[0]).toMatchObject({
      code: "K7QX2M",
      source: "bot",
      level: "error",
      message: "Interaction failed: Missing Permissions",
      context: "/ban",
      guildId: G,
      userId: U,
      release: "abc123",
    });
    expect(String(rows[0]?.detail)).not.toContain("secret");
  });

  it("makes a code when none is given, and ignores ids that aren't Discord ids", () => {
    const log = new ErrorLog();
    const code = log.capture("warn", "Starboard failed", { guildId: "nope", step: "Votes" });
    expect(code).toMatch(/^[A-Z2-9]{6}$/);
    const rows = (log as unknown as { buffer: Record<string, unknown>[] }).buffer;
    expect(rows[0]).toMatchObject({ guildId: null, context: "Votes", level: "warn" });
  });

  it("says which table and why for a failed database query, and keeps the cause", () => {
    const log = new ErrorLog();
    const failed = (at: string) =>
      Object.assign(
        new Error(`Failed query: select "id" from "giveaways" where "ends_at" <= $1
params: ${at}`),
        {
          cause: Object.assign(new Error("write CONNECTION_DESTROYED"), {
            code: "CONNECTION_DESTROYED",
          }),
        },
      );
    log.capture("error", "Giveaway sweep failed", {
      step: "Giveaway sweep",
      error: failed("2026-12-03T23:05:55.792Z"),
    });
    log.capture("error", "Giveaway sweep failed", {
      step: "Giveaway sweep",
      error: failed("2026-12-03T23:18:56.005Z"),
    });
    const rows = (log as unknown as { buffer: Record<string, unknown>[] }).buffer;
    expect(rows[0]?.message).toBe(
      "Giveaway sweep failed: Database query on giveaways failed: the connection was closed while it waited",
    );
    expect(rows[1]?.fingerprint).toBe(rows[0]?.fingerprint);
    expect(String(rows[0]?.detail)).toContain("CONNECTION_DESTROYED");
  });

  it("keeps at most 10 of the same problem a minute", () => {
    const log = new ErrorLog();
    const now = 1_000_000;
    for (let i = 0; i < 25; i++)
      log.capture("error", "Ranks failed", { guildId: G, error: new Error(`row ${i}`) }, now);
    expect(log.pending).toBe(10);
    expect(log.dropped).toBe(15);
    log.capture("error", "Ranks failed", { guildId: G, error: new Error("row 99") }, now + 61_000);
    expect(log.pending).toBe(11);
  });
});
