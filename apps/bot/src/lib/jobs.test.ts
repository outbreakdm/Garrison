import { describe, expect, it } from "vitest";
import { JobTracker } from "./jobs.js";

describe("the job tracker", () => {
  it("adds up runs and errors between writes, keeping the latest times", () => {
    const jobs = new JobTracker();
    const t = new Date("2026-12-02T10:00:00Z");
    jobs.started("Votes", 60_000, t);
    jobs.ok("Votes", 60_000, 120.4, t);
    jobs.failed("Votes", 60_000, 80, new Error("Discord said 500"), new Date(t.getTime() + 60_000));
    const rows = [...(jobs as unknown as { pending: Map<string, unknown> }).pending.values()];
    expect(rows).toEqual([
      {
        name: "Votes",
        everyMs: 60_000,
        lastStartedAt: t,
        lastOkAt: t,
        lastErrorAt: new Date(t.getTime() + 60_000),
        lastError: "Discord said 500",
        lastMs: 80,
        runs: 2,
        errors: 1,
      },
    ]);
  });
});
