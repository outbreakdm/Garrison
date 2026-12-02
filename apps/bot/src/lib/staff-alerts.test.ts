import { describe, expect, it } from "vitest";
import { type AlertCheckInput, currentProblems } from "./staff-alerts.js";

const now = Date.parse("2026-12-02T12:00:00Z");
const calm: AlertCheckInput = {
  errorsNow: 2,
  errorsBefore: 2,
  queue: { waiting: 1, oldestAt: new Date(now - 5_000) },
  jobs: [{ name: "Votes", overdue: false, failing: false, lastError: null }],
  webhooks: [{ source: "stripe", failsInRow: 0, lastFailAt: null, lastFail: null }],
  pausedSteps: new Set(),
  now,
};

describe("staff alerts", () => {
  it("say nothing when all is well", () => {
    expect([...currentProblems(calm).keys()]).toEqual([]);
  });

  it("spot an error spike, but not a busy hour that was always busy", () => {
    expect(currentProblems({ ...calm, errorsNow: 40, errorsBefore: 3 }).has("errors")).toBe(true);
    expect(currentProblems({ ...calm, errorsNow: 40, errorsBefore: 20 }).has("errors")).toBe(false);
    expect(currentProblems({ ...calm, errorsNow: 10, errorsBefore: 0 }).has("errors")).toBe(false);
  });

  it("spot a stuck queue, an overdue job and a failing webhook", () => {
    const p = currentProblems({
      ...calm,
      queue: { waiting: 3, oldestAt: new Date(now - 6 * 60_000) },
      jobs: [
        { name: "Alert sweep", overdue: true, failing: true, lastError: "401" },
        { name: "Ticket sweep", overdue: true, failing: false, lastError: null },
      ],
      webhooks: [
        { source: "stripe", failsInRow: 6, lastFailAt: new Date(now - 60_000), lastFail: "400" },
        { source: "dbl", failsInRow: 9, lastFailAt: new Date(now - 3 * 3_600_000), lastFail: "x" },
      ],
      pausedSteps: new Set(["Ticket sweep"]),
    });
    expect([...p.keys()].sort()).toEqual(["job:Alert sweep", "queue", "webhook:stripe"]);
  });
});
