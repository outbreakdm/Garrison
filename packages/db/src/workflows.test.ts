import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { entitlements } from "./plans";
import { checkQmSettings, qmSettingValueText } from "./qm-settings";
import { upsertGuild } from "./repo/guilds";
import { applySettingsChange } from "./repo/settings";
import {
  countWorkflowRuns,
  getWorkflows,
  listWorkflowGuilds,
  listWorkflowRuns,
  pruneWorkflowRuns,
  recordWorkflowRun,
  workflowRanFor,
} from "./repo/workflows";
import { createTestDb } from "./testing";
import {
  activeWorkflows,
  checkWorkflows,
  dryRunWorkflow,
  fillWorkflowText,
  parseWorkflow,
  readWorkflows,
  type Workflow,
  workflowHolds,
  workflowStarts,
  workflowWords,
} from "./workflows";

const G = "100000000000000001";
const ROLE = "200000000000000001";
const STAFF = "200000000000000002";
const CHANNEL = "300000000000000001";
const free = entitlements("free");
const pro = entitlements("pro");
const w = (over: Partial<Workflow> = {}): Workflow => ({
  id: `flow${Math.random().toString(36).slice(2, 8).padEnd(6, "0")}`,
  name: "Missed raid",
  enabled: true,
  event: "raid_missed",
  arg: null,
  conditions: [],
  steps: [{ kind: "post", channelId: CHANNEL, text: "{name} missed {what}", pingRoleId: STAFF }],
  ...over,
});

describe("workflow rules", () => {
  it("reads one back exactly, and refuses what wouldn't work", () => {
    const one = w({ conditions: [{ kind: "raids_missed", value: "3" }] });
    expect(parseWorkflow(JSON.parse(JSON.stringify(one)))).toEqual({ ok: true, value: one });
    const error = (over: object) => {
      const r = parseWorkflow({ ...one, ...over });
      return r.ok ? null : r.error;
    };
    expect(error({ name: " " })).toMatch(/name/);
    expect(error({ event: "toString" })).toMatch(/what starts it/);
    expect(error({ event: "role_given" })).toMatch(/pick the role/);
    expect(error({ steps: [] })).toMatch(/at least one/);
    expect(error({ steps: [{ kind: "dm", text: "hi @everyone" }] })).toMatch(/@everyone/);
    expect(error({ steps: [{ kind: "give_role", roleId: ROLE, hours: 0 }] })).toMatch(/hours/);
    expect(error({ steps: [{ kind: "wait", minutes: 0 }] })).toMatch(/wait/);
    expect(parseWorkflow(w({ steps: [{ kind: "wait", minutes: 15 }] })).ok).toBe(true);
    expect(error({ conditions: [{ kind: "level_at_least", value: "0" }] })).toMatch(/1 to 500/);
    expect(error({ conditions: Array(4).fill({ kind: "has_role", value: ROLE }) })).toMatch(/3/);
  });

  it("drops an argument its event doesn't take", () => {
    const r = parseWorkflow(w({ event: "boosts", arg: "5" }));
    expect(r.ok && r.value.arg).toBeNull();
  });

  it("keeps to the plan: Free runs the first 3 and can't add past them", () => {
    const list = [w(), w(), w(), w()];
    expect(checkWorkflows(list, free).ok).toBe(false);
    expect(checkWorkflows(list, free, list).ok).toBe(true);
    expect(checkWorkflows(list, pro).ok).toBe(true);
    expect(activeWorkflows(list, free)).toHaveLength(3);
    // Turning one off doesn't wake a paused one.
    expect(activeWorkflows([w({ enabled: false }), ...list], free)).toHaveLength(2);
    expect(readWorkflows([...list, { junk: true }])).toHaveLength(4);
  });

  it("starts on its event and argument, when every condition holds", () => {
    expect(workflowStarts(w({ event: "level_reached", arg: "10" }), "level_reached", "10")).toBe(
      true,
    );
    expect(workflowStarts(w({ event: "level_reached", arg: "10" }), "level_reached", "11")).toBe(
      false,
    );
    expect(workflowStarts(w({ event: "level_reached" }), "level_reached", "11")).toBe(true);
    const facts = { roleIds: new Set([ROLE]), accountAgeDays: 7, level: 5, raidsMissed: 2 };
    const holds = (...conditions: Workflow["conditions"]) =>
      workflowHolds(w({ conditions }), facts);
    expect(holds({ kind: "has_role", value: ROLE }, { kind: "level_at_least", value: "5" })).toBe(
      true,
    );
    expect(holds({ kind: "has_role", value: ROLE }, { kind: "raids_missed", value: "3" })).toBe(
      false,
    );
    expect(holds({ kind: "lacks_role", value: ROLE })).toBe(false);
    expect(holds({ kind: "account_younger", value: "7" })).toBe(false);
    expect(holds({ kind: "account_older", value: "7" })).toBe(true);
  });

  it("fills a text once, so a name can't add a placeholder", () => {
    expect(
      fillWorkflowText("{user} {name} {what} {count}", {
        userId: "1",
        name: "{what}",
        server: "S",
        count: 1200,
        what: "Onyxia",
      }),
    ).toBe("<@1> {what} Onyxia 1,200");
  });

  it("dry-runs against a sample member without inventing side effects", () => {
    const flow = w({
      conditions: [{ kind: "has_role", value: ROLE }],
      steps: [
        { kind: "wait", minutes: 5 },
        { kind: "post", channelId: CHANNEL, text: "{name} missed {what}", pingRoleId: null },
      ],
    });
    const vars = { userId: "1", name: "Ana", server: "Night Watch", count: 12, what: "Onyxia" };
    const miss = dryRunWorkflow(
      flow,
      { roleIds: new Set(), accountAgeDays: 40, level: 1, raidsMissed: 0 },
      vars,
      (id) => (id === CHANNEL ? "#officers" : "@Raider"),
    );
    expect(miss.holds).toBe(false);
    expect(miss.steps[0]?.detail).toMatch(/Skipped/);
    const hit = dryRunWorkflow(
      flow,
      { roleIds: new Set([ROLE]), accountAgeDays: 40, level: 1, raidsMissed: 0 },
      vars,
      (id) => (id === CHANNEL ? "#officers" : "@Raider"),
    );
    expect(hit.holds).toBe(true);
    expect(hit.steps[1]?.detail).toBe("Ana missed Onyxia");
    expect(hit.steps[0]?.detail).toMatch(/restarts/);
  });

  it("says itself in words", () => {
    const words = workflowWords(
      w({
        event: "account_linked",
        arg: "wow",
        conditions: [{ kind: "account_older", value: "30" }],
        steps: [
          { kind: "give_role", roleId: ROLE, hours: 48 },
          { kind: "dm", text: "hi" },
        ],
      }),
      () => "@Raider",
    );
    expect(words.when).toBe("Someone links a proven WoW character");
    expect(words.conditions).toEqual(["their account is at least 30 days old"]);
    expect(words.steps).toEqual(["give @Raider for 2 days", "DM them"]);
  });
});

describe("workflows in the database", () => {
  let db: Db;
  let exec: (sql: string) => Promise<unknown>;
  let close: () => Promise<void>;
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await upsertGuild(db, { id: G, name: "Guild" });
  });
  afterAll(() => close());

  it("saves through Settings history as the website, and is read and logged as the bot", async () => {
    const one = w();
    await exec("SET ROLE garrison_web");
    const saved = await applySettingsChange(db, {
      guildId: G,
      module: "workflows",
      patch: { workflows: [one] },
      userId: "1",
      username: "mira",
    });
    expect(saved.ok).toBe(true);
    await expect(
      recordWorkflowRun(db, {
        guildId: G,
        workflowId: one.id,
        workflowName: "x",
        userId: "5",
        username: "a",
        problem: null,
      }),
    ).rejects.toThrow();

    await exec("RESET ROLE; SET ROLE garrison_bot");
    expect(readWorkflows(await getWorkflows(db, G))).toEqual([one]);
    expect(await listWorkflowGuilds(db, "raid_missed")).toEqual([G]);
    expect(await listWorkflowGuilds(db, "boosts")).toEqual([]);
    const run = {
      guildId: G,
      workflowId: one.id,
      workflowName: one.name,
      userId: "5",
      username: "a",
    };
    await recordWorkflowRun(db, { ...run, problem: null });
    await recordWorkflowRun(db, { ...run, problem: "No channel." });
    expect(await workflowRanFor(db, run, new Date(Date.now() - 60_000))).toBe(true);
    expect(await workflowRanFor(db, { ...run, userId: "6" }, new Date(0))).toBe(false);
    expect((await countWorkflowRuns(db, G, new Date(0))).get(one.id)).toEqual({
      runs: 2,
      problems: 1,
    });
    await pruneWorkflowRuns(db);
    expect(await listWorkflowRuns(db, G)).toHaveLength(2);
    await pruneWorkflowRuns(db, new Date(Date.now() + 31 * 86_400_000));
    expect(await listWorkflowRuns(db, G)).toHaveLength(0);
    await exec("RESET ROLE");
  });

  it("lets the AI assistant add one with roles the plan makes, never giving a staff role", async () => {
    const lookup = {
      channel: (id: string) => (id === CHANNEL ? ("text" as const) : null),
      role: (id: string) =>
        id === STAFF
          ? { name: "Officer", status: "dangerous" as const }
          : id === ROLE
            ? { name: "Raider", status: "ok" as const }
            : null,
      created: (ref: string) => (ref === "verified-wow" ? ("role" as const) : null),
    };
    const propose = (steps: object[]) =>
      checkQmSettings(
        db,
        G,
        [
          {
            module: "workflows",
            field: "workflows",
            value: [{ name: "Proven", event: "account_linked", arg: "wow", conditions: [], steps }],
          },
        ],
        lookup,
        pro,
      );
    const good = await propose([
      { kind: "give_role", roleId: "verified-wow", hours: null },
      { kind: "post", channelId: CHANNEL, text: "{name} is in", pingRoleId: STAFF },
    ]);
    if (!good.ok) throw new Error(good.errors.join());
    const [change] = good.changes;
    expect(((change?.to ?? []) as Workflow[])[0]?.steps[0]).toMatchObject({
      roleId: "verified-wow",
    });
    // The saved one stays: what applying writes holds both.
    expect(((good.full.workflows?.workflows ?? []) as Workflow[]).length).toBe(2);
    expect(qmSettingValueText("workflows", "workflows", change?.to, (x) => `<${x}>`)).toContain(
      "“Proven”: Someone links a proven WoW character → give <verified-wow>",
    );
    const bad = await propose([{ kind: "give_role", roleId: STAFF, hours: null }]);
    expect(bad.ok).toBe(false);
  });
});
