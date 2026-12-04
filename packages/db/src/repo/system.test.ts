import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import {
  listJobRuns,
  listReleases,
  listWebhookHealth,
  recordRelease,
  recordWebhook,
  requestQueue,
  saveJobRuns,
} from "./system";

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

describe("system health (migration 0109)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
  });
  afterAll(() => close());

  it("the bot keeps its job rows; totals add up and times only move forward", async () => {
    await as("garrison_bot");
    const t0 = new Date(Date.now() - 10 * 60_000);
    const t1 = new Date(Date.now() - 60_000);
    await saveJobRuns(db, [
      {
        name: "Votes",
        everyMs: 60_000,
        lastStartedAt: t1,
        lastOkAt: t1,
        lastErrorAt: null,
        lastError: null,
        lastMs: 120,
        runs: 3,
        errors: 0,
      },
      {
        name: "Alert sweep",
        everyMs: 60_000,
        lastStartedAt: t0,
        lastOkAt: null,
        lastErrorAt: t0,
        lastError: "Twitch said 401",
        lastMs: 900,
        runs: 1,
        errors: 1,
      },
    ]);
    // An older write arriving late doesn't move times back.
    await saveJobRuns(db, [
      {
        name: "Votes",
        everyMs: 60_000,
        lastStartedAt: t0,
        lastOkAt: t0,
        lastErrorAt: null,
        lastError: null,
        lastMs: null,
        runs: 2,
        errors: 0,
      },
    ]);
    expect(await refused(exec("DELETE FROM job_runs"))).toMatch(/permission denied/);

    await as("garrison_web");
    const jobs = await listJobRuns(db);
    expect(jobs[0]).toMatchObject({ name: "Alert sweep", overdue: true, failing: true });
    expect(jobs.find((j) => j.name === "Votes")).toMatchObject({
      runs: 5,
      lastMs: 120,
      overdue: false,
      failing: false,
    });
    expect(jobs.find((j) => j.name === "Votes")?.lastOkAt?.getTime()).toBe(t1.getTime());
    expect(await refused(exec("UPDATE job_runs SET runs = 0"))).toMatch(/permission denied/);
  });

  it("the dashboard counts webhook deliveries, and a good one ends a bad run", async () => {
    await as("garrison_web");
    await recordWebhook(db, "stripe", false, "Bad signature");
    await recordWebhook(db, "stripe", false, "Bad signature");
    let [stripe] = await listWebhookHealth(db);
    expect(stripe).toMatchObject({ source: "stripe", failsInRow: 2, fails: 2, oks: 0 });
    await recordWebhook(db, "stripe", true);
    [stripe] = await listWebhookHealth(db);
    expect(stripe).toMatchObject({ failsInRow: 0, fails: 2, oks: 1, lastFail: "Bad signature" });
    // The bot reads them for its alerts to staff (migration 0110), and can't change them.
    await as("garrison_bot");
    expect(await listWebhookHealth(db)).toHaveLength(1);
    expect(await refused(exec("UPDATE webhook_health SET fails = 0"))).toMatch(/permission denied/);
  });

  it("each side records only its own versions, once", async () => {
    await as("garrison_bot");
    expect(await recordRelease(db, "bot", "abc1234")).toBeNull();
    expect(await recordRelease(db, "bot", "abc1234")).toBeNull();
    // Refused without throwing; the error comes back for the caller to log.
    expect(await recordRelease(db, "web", "abc1234")).toBeTruthy();
    await as("garrison_web");
    await recordRelease(db, "web", "abc1234");
    const list = await listReleases(db);
    expect(list.map((r) => `${r.component}:${r.version}`).sort()).toEqual([
      "bot:abc1234",
      "web:abc1234",
    ]);
    expect(await requestQueue(db)).toEqual({ waiting: 0, running: 0, oldestAt: null });
  });
});
