import { describe, expect, it } from "vitest";
import {
  clipText,
  describeError,
  errorFingerprint,
  newRefCode,
  normalizeErrorMessage,
  pausedBy,
  pausedText,
  readRefCode,
  readWebRef,
  SWITCH_AREAS,
} from "./staff";

describe("reference codes", () => {
  it("are six easy-to-read characters, and read back however they're typed", () => {
    const code = newRefCode();
    expect(code).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(readRefCode(code)).toBe(code);
    expect(readRefCode(` ref ${code.toLowerCase()} `)).toBe(code);
    expect(readRefCode("Ref: K7QX-2M")).toBe("K7QX2M");
    expect(readRefCode("K7QX2")).toBeNull();
    expect(readRefCode("K7QX2O")).toBeNull(); // no O
  });

  it("dashboard references are Next's digest", () => {
    expect(readWebRef("Reference 2481203345")).toBe("2481203345");
    expect(readWebRef("1234@E12")).toBe("1234@E12");
    expect(readWebRef("abc")).toBeNull();
  });
});

describe("fingerprints", () => {
  it("group the same problem with different ids and numbers", () => {
    const a = errorFingerprint("bot", "/ban", "Unknown Member 123456789012345678 after 30 ms");
    const b = errorFingerprint("bot", "/ban", "Unknown Member 876543210987654321 after 45 ms");
    expect(a).toBe(b);
    expect(a).toMatch(/^[0-9a-f]{16}$/);
    expect(errorFingerprint("bot", "/kick", "Unknown Member 1")).not.toBe(a);
    expect(errorFingerprint("web", "/ban", "Unknown Member 1")).not.toBe(
      errorFingerprint("bot", "/ban", "Unknown Member 1"),
    );
  });

  it("normalize quotes and uuids", () => {
    expect(normalizeErrorMessage(`Channel "general" 0b9e8f3a-1c2d-4e5f-8a9b-0c1d2e3f4a5b`)).toBe(
      'Channel "…" <uuid>',
    );
    expect(clipText("abcdef", 4)).toBe("abc…");
    expect(clipText("abc", 4)).toBe("abc");
  });

  it("read the same at any time of day", () => {
    const at = (t: string) =>
      errorFingerprint(
        "bot",
        "Economy sweep",
        `Failed query: select 1
params: done,${t},100`,
      );
    expect(at("2026-12-04T00:45:55.591Z")).toBe(at("2026-12-03T21:58:55.143Z"));
    expect(normalizeErrorMessage("at 2026-12-04 00:45:55+00 and 2026-12-04T00:45Z")).toBe(
      "at <time> and <time>",
    );
  });
});

/** Drizzle's wrapper, as production logged it on 2026-12-04. */
function failedQuery(sql: string, params: string, cause?: unknown) {
  return Object.assign(
    new Error(`Failed query: ${sql}
params: ${params}`),
    { cause },
  );
}

describe("describing an error", () => {
  const destroyed = Object.assign(new Error("write CONNECTION_DESTROYED"), {
    code: "CONNECTION_DESTROYED",
  });

  it("names the table and the reason for a failed database query", () => {
    const select = failedQuery(
      'select "id", "guild_id", "from_id" from "economy_purchases" where ("economy_purchases"."status" = $1) limit $2',
      "done,2026-12-04T00:45:55.591Z,100",
      destroyed,
    );
    expect(describeError(select)).toBe(
      "Database query on economy_purchases failed: the connection was closed while it waited",
    );
    const update = failedQuery(
      'update "dashboard_actions" set "status" = $1 where "dashboard_actions"."id" = $2',
      "failed,1",
      Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" }),
    );
    expect(describeError(update)).toBe(
      "Database query on dashboard_actions failed: canceling statement due to statement timeout (57014)",
    );
    expect(describeError(failedQuery('insert into "ai_usage" ("x") values ($1)', "1"))).toBe(
      "Database query on ai_usage failed",
    );
    expect(describeError(failedQuery("with x as (select 1) select * from x", ""))).toBe(
      "Database query failed",
    );
  });

  it("keeps other messages, adding a cause they don't already say", () => {
    expect(describeError(new Error("Missing Permissions"))).toBe("Missing Permissions");
    expect(describeError(Object.assign(new Error("Fetch failed"), { cause: destroyed }))).toBe(
      "Fetch failed (the connection was closed while it waited)",
    );
    expect(describeError("plain text")).toBe("plain text");
    expect(describeError(undefined)).toBeNull();
  });
});

describe("kill switches", () => {
  const G = "200000000000000110";
  const all = (area: string) => ({ area, guildId: "", reason: "r" });
  const one = (area: string, guildId = G) => ({ area, guildId, reason: "r" });

  it("match commands, components, requests and steps to their area", () => {
    expect(pausedBy([all("ai")], G, { command: "qm" })?.area).toBe("ai");
    expect(pausedBy([all("ai")], G, { customId: "qm:apply:1" })?.area).toBe("ai");
    expect(pausedBy([all("ai")], G, { customId: "qmx:1" })).toBeNull();
    expect(pausedBy([all("ai")], G, { action: "qm_chat" })?.area).toBe("ai");
    expect(pausedBy([all("ai")], G, { command: "ban" })).toBeNull();
    expect(pausedBy([all("tickets")], null, { step: "Ticket sweep" })?.area).toBe("tickets");
    expect(pausedBy([all("verification")], G, { customId: "gate:verify" })?.area).toBe(
      "verification",
    );
    expect(pausedBy([all("verification")], G, { customId: "gate:restore:1" })).toBeNull();
  });

  it("a switch for one server pauses only there, and never a sweep", () => {
    expect(pausedBy([one("economy")], G, { command: "daily" })?.area).toBe("economy");
    expect(pausedBy([one("economy")], "200000000000000111", { command: "daily" })).toBeNull();
    expect(pausedBy([one("tickets")], G, { step: "Ticket sweep" })).toBeNull();
  });

  it("everything pauses all but sweeps and staff requests", () => {
    expect(pausedBy([all("everything")], G, { command: "ban" })?.area).toBe("everything");
    expect(pausedBy([all("everything")], G, { action: "staff_health" })).toBeNull();
    expect(pausedBy([all("everything")], null, { step: "Votes" })).toBeNull();
    expect(pausedText(all("everything"))).toMatch(/^Garrison is paused/);
    expect(pausedText(all("ai"))).toMatch(/^AI assistant is paused/);
  });

  it("names only real commands", () => {
    const known = new Set(
      "warn timeout kick ban purge case history moderation note lockdown verify security balance daily pay shop buy money health guide lfg raid rank leaderboard ranks rankcard logs qm link unlink roster access ticket giveaway suggest tag temprole birthday trivia vote".split(
        " ",
      ),
    );
    for (const area of Object.values(SWITCH_AREAS))
      for (const c of area.commands) expect(known, c).toContain(c);
  });
});
