import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import {
  funnelSummary,
  hasFunnelEvent,
  maybeRecordSetupCompleted,
  recordFunnelEvent,
} from "./funnel";
import { upsertGuild } from "./guilds";
import { createOpsEvent } from "./ops";
import { createLfgPost, setLfgPanelMessage } from "./rally";
import { applySettingsChange } from "./settings";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const G = "100000000000000001";
const as = async (role: string) => {
  await exec("RESET ROLE");
  await exec(`SET ROLE ${role}`);
};

describe("funnel events (migration 0119)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await upsertGuild(db, { id: G, name: "Funnel Guild" });
  });
  afterAll(async () => {
    await close();
  });

  it("records each kind once per server", async () => {
    await as("garrison_bot");
    expect(await recordFunnelEvent(db, G, "first_ai_build")).toBe(true);
    expect(await recordFunnelEvent(db, G, "first_ai_build")).toBe(false);
    expect(await recordFunnelEvent(db, G, "supply_pack")).toBe(true);
    await exec("RESET ROLE");
    expect(await hasFunnelEvent(db, G, "first_ai_build")).toBe(true);
    expect(await hasFunnelEvent(db, G, "upgraded")).toBe(false);
  });

  it("lets the billing login record a purchase, and the dashboard read the funnel", async () => {
    await as("garrison_billing");
    expect(await recordFunnelEvent(db, G, "upgraded")).toBe(true);
    await as("garrison_web");
    const summary = await funnelSummary(db, new Date(Date.now() - 86_400_000));
    const upgraded = summary.steps.find((s) => s.kind === "upgraded");
    expect(upgraded?.count).toBe(1);
    expect(summary.steps[0]?.kind).toBe("joined");
    expect(summary.steps[0]?.count).toBeGreaterThanOrEqual(1);
    await exec("RESET ROLE");
  });

  it("records the first group or raid from the same create the bot uses", async () => {
    await as("garrison_bot");
    const start = new Date(Date.now() + 3_600_000);
    const post = await createLfgPost(db, {
      guildId: G,
      channelId: "200000000000000001",
      hostId: "300000000000000001",
      hostSlot: "DPS",
      title: "First group",
      note: null,
      slots: [{ name: "DPS", count: 3 }],
      startsAt: start,
      expiresAt: new Date(start.getTime() + 3_600_000),
    });
    expect(post).not.toBeNull();
    const raid = await createOpsEvent(db, {
      guildId: G,
      channelId: "200000000000000001",
      hostId: "300000000000000001",
      title: "First raid",
      note: null,
      slots: [{ name: "DPS", count: 3 }],
      startsAt: start,
      timezone: "UTC",
      repeatWeekly: false,
    });
    expect(raid).not.toBeNull();
    await exec("RESET ROLE");
    expect(await hasFunnelEvent(db, G, "first_group_or_raid")).toBe(true);
  });

  it("records setup completed only when every Overview step is actually done", async () => {
    await as("garrison_web");
    expect(await maybeRecordSetupCompleted(db, G)).toBe(false);
    await applySettingsChange(db, {
      guildId: G,
      module: "automod",
      patch: { enabled: true },
      userId: "1",
      username: "owner",
    });
    await applySettingsChange(db, {
      guildId: G,
      module: "welcome",
      patch: { joinEnabled: true, joinChannelId: "200000000000000001" },
      userId: "1",
      username: "owner",
    });
    expect(await maybeRecordSetupCompleted(db, G)).toBe(false);
    await exec("RESET ROLE");
    await exec(
      `INSERT INTO qm_builds (guild_id, version, requested_by_id, requested_by_tag, prompt, summary, plan, model, status, applied_at)
       VALUES ('${G}', 1, '1', 'owner', 'build', 'done', '[]'::jsonb, 'test', 'applied', now())`,
    );
    await as("garrison_web");
    // Protect, Welcome and Build are not enough: the LFG panel still has to be posted.
    // The earlier test already scheduled a raid, which is the Overview's raid step.
    expect(await maybeRecordSetupCompleted(db, G)).toBe(false);
    await exec("RESET ROLE");
    await as("garrison_bot");
    await setLfgPanelMessage(db, G, {
      channelId: "200000000000000001",
      messageId: "400000000000000001",
    });
    await exec("RESET ROLE");
    expect(await hasFunnelEvent(db, G, "setup_completed")).toBe(true);
    await as("garrison_web");
    expect(await maybeRecordSetupCompleted(db, G)).toBe(false);
    await exec("RESET ROLE");
  });
});
