import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { upsertGuild } from "./repo/guilds";
import {
  closeReport,
  countOpenReports,
  fileReport,
  getReportSettings,
  listReports,
} from "./repo/reports";
import { applySettingsChange } from "./repo/settings";
import { checkReportSettings, REPORT_LIMITS, reportReasonProblem } from "./reports";
import { createTestDb } from "./testing";

const G = "100000000000000001";
const A = "500000000000000001";
const B = "500000000000000002";
const MSG = "300000000000000001";

describe("report rules", () => {
  it("asks for a reason and keeps settings to snowflakes", () => {
    expect(reportReasonProblem("  ")).toMatch(/why/);
    expect(reportReasonProblem("spam")).toBeNull();
    expect(checkReportSettings({ enabled: true, channelId: "nope" }).ok).toBe(false);
    expect(checkReportSettings({ enabled: true, channelId: "300000000000000001" })).toEqual({
      ok: true,
      value: { enabled: true, channelId: "300000000000000001", staffRoleId: null },
    });
  });
});

describe("report storage, rate limits and dedupe", () => {
  let db: Db;
  let exec: (sql: string) => Promise<unknown>;
  let close: () => Promise<void>;

  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await upsertGuild(db, { id: G, name: "Night Watch" });
  });
  afterAll(() => close());

  const file = (over: Partial<Parameters<typeof fileReport>[1]> = {}, now?: Date) =>
    fileReport(
      db,
      {
        guildId: G,
        reporterId: A,
        reporterTag: "ana",
        targetId: B,
        targetTag: "bo",
        channelId: "200000000000000001",
        messageId: MSG,
        snippet: "buy gold",
        reason: "Spam",
        ...over,
      },
      now,
    );

  it("lets the dashboard save settings and the bot store a report", async () => {
    await exec("SET ROLE garrison_web");
    const saved = await applySettingsChange(db, {
      guildId: G,
      module: "reports",
      patch: { enabled: true, channelId: "200000000000000001", staffRoleId: "400000000000000001" },
      userId: "1",
      username: "mira",
    });
    expect(saved.ok).toBe(true);
    expect(await getReportSettings(db, G)).toMatchObject({
      channelId: "200000000000000001",
      staffRoleId: "400000000000000001",
    });
    await exec("RESET ROLE");
    await exec("SET ROLE garrison_bot");
    const first = await file();
    expect(first.ok).toBe(true);
    expect(await countOpenReports(db, G)).toBe(1);
    await exec("RESET ROLE");
  });

  it("rate-limits a reporter and refuses a duplicate of the same message", async () => {
    await exec("SET ROLE garrison_bot");
    const again = await file();
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.error).toMatch(/minute|already reported/);
    const later = new Date(Date.now() + REPORT_LIMITS.gapMs + 1_000);
    const dup = await file({ reason: "Still spam" }, later);
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error).toMatch(/already reported this message/);
    const other = await file({ messageId: "300000000000000099", reason: "Other" }, later);
    expect(other.ok).toBe(true);
    await exec("RESET ROLE");
  });

  it("closes an open report once", async () => {
    await exec("SET ROLE garrison_bot");
    const [open] = await listReports(db, G, "open");
    if (!open) throw new Error("expected an open report");
    const closed = await closeReport(db, G, open.id, { status: "dismissed", handledBy: "9" });
    expect(closed?.status).toBe("dismissed");
    expect(await closeReport(db, G, open.id, { status: "warned", handledBy: "9" })).toBeNull();
    await exec("RESET ROLE");
  });
});
