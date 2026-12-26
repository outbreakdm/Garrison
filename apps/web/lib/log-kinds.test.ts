import { ledgerTypeLabels } from "@garrison/brand";
import { describe, expect, it } from "vitest";
import { dayStart, kindOf, logQuery, readLogFilter } from "./log-kinds";

describe("the log's filters", () => {
  it("puts every event type in a kind, so none hides from the pills", () => {
    expect(Object.keys(ledgerTypeLabels).filter((t) => !kindOf(t))).toEqual([]);
  });
  it("reads real days only", () => {
    expect(dayStart("2026-12-01")?.toISOString()).toBe("2026-12-01T00:00:00.000Z");
    expect(dayStart("2026-12-31", 1)?.toISOString()).toBe("2027-01-01T00:00:00.000Z");
    for (const bad of ["2026-02-31", "yesterday", "", undefined])
      expect(dayStart(bad)).toBe(undefined);
  });
  it("turns the address into a query, ignoring what it doesn't know", () => {
    const junk = readLogFilter({ kind: "x", type: "drop table", channel: "1", from: "soon" });
    expect(Object.values(junk).filter(Boolean)).toEqual([]);
    const id = "123456789012345678";
    const f = readLogFilter({ kind: "messages", from: "2026-12-01", to: "2026-12-01", did: "1" });
    expect(logQuery(f, id)).toEqual({
      actorId: id,
      type: ["message_delete", "message_edit", "message_delete_by_mod", "message_bulk_delete"],
      channelId: undefined,
      from: new Date("2026-12-01T00:00:00Z"),
      to: new Date("2026-12-02T00:00:00Z"),
    });
  });
});
