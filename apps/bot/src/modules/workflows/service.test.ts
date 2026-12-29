import {
  applySettingsChange,
  getTimedRole,
  listWorkflowRuns,
  setRosterShare,
  upsertGuild,
  upsertLink,
  type Workflow,
} from "@garrison/db";
import { createTestDb } from "@garrison/db/testing";
import {
  type Client,
  Collection,
  type Guild,
  type GuildMember,
  PermissionFlagsBits,
  PermissionsBitField,
} from "discord.js";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { BotContext } from "../../commands/types.js";
import { Controls } from "../../lib/controls.js";
import {
  onMemberUpdate,
  resetWorkflows,
  runWorkflows,
  serverWorkflows,
  sweepWorkflows,
} from "./service.js";

const G = "100000000000000001";
const USER = "500000000000000001";
const RAIDER = "200000000000000001";
const OFFICER = "200000000000000002";
const CHANNEL = "300000000000000001";

let test: Awaited<ReturnType<typeof createTestDb>>;
const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() };
let ctx: BotContext;

const role = (id: string, name: string, bits = 0n) => ({
  id,
  name,
  position: 3,
  managed: false,
  permissions: new PermissionsBitField(bits),
});
const roles = [role(RAIDER, "Raider"), role(OFFICER, "Officer", PermissionFlagsBits.BanMembers)];

/** A server with one member, whose role changes come back as Discord sends them. */
function world(has: string[] = []) {
  const send = vi.fn(async (_: { content: string; allowedMentions: object }) => ({}));
  const dm = vi.fn(async (_: { content: string }) => ({}));
  const cache = new Collection(roles.filter((r) => has.includes(r.id)).map((r) => [r.id, r]));
  const member = {
    id: USER,
    displayName: "Ana",
    user: { username: "ana", bot: false },
    premiumSince: null,
    send: dm,
    roles: {
      cache,
      add: vi.fn(async (r: (typeof roles)[0]) => void cache.set(r.id, r)),
      remove: vi.fn(async (r: (typeof roles)[0]) => void cache.delete(r.id)),
    },
  };
  const me = {
    roles: { highest: { position: 10 } },
    permissions: new PermissionsBitField(PermissionFlagsBits.ManageRoles),
  };
  const guild = {
    id: G,
    name: "Night Watch",
    memberCount: 128,
    client: { user: { id: "900000000000000001" } },
    members: {
      me,
      cache: new Collection([[USER, member]]),
      fetch: async (id: string) => {
        if (id !== USER) throw new Error("Unknown Member");
        return member;
      },
    },
    roles: { cache: new Collection(roles.map((r) => [r.id, r])) },
    channels: {
      cache: new Collection([
        [
          CHANNEL,
          {
            id: CHANNEL,
            name: "officers",
            isSendable: () => true,
            permissionsFor: () => new PermissionsBitField(PermissionsBitField.All),
            send,
          },
        ],
      ]),
    },
  } as unknown as Guild;
  Object.assign(member, { guild });
  return { guild, member: member as unknown as GuildMember, raw: member, send, dm };
}

let n = 0;
const w = (over: Partial<Workflow>): Workflow => ({
  id: `flow${String(n++).padStart(4, "0")}`,
  name: "Flow",
  enabled: true,
  event: "raid_missed",
  arg: null,
  conditions: [],
  steps: [{ kind: "post", channelId: CHANNEL, text: "{name} missed {what}", pingRoleId: OFFICER }],
  ...over,
});
async function save(workflows: Workflow[]) {
  const r = await applySettingsChange(test.db, {
    guildId: G,
    module: "workflows",
    patch: { workflows },
    userId: "1",
    username: "mira",
  });
  if (!r.ok) throw new Error(r.reason);
}

beforeAll(async () => {
  test = await createTestDb();
  await upsertGuild(test.db, { id: G, name: "Night Watch" });
});
afterAll(() => test.close());
beforeEach(async () => {
  resetWorkflows();
  ctx = { db: test.db, logger } as unknown as BotContext;
  await test.exec(
    "DELETE FROM workflow_runs; DELETE FROM workflow_waits; DELETE FROM timed_roles; DELETE FROM workflow_settings",
  );
});

describe("workflows", () => {
  it("posts about a missed raid, pinging only the role it names, and keeps the run", async () => {
    const { guild, send } = world();
    await save([w({})]);
    const signal = { event: "raid_missed", guild, userId: USER, what: "Onyxia @everyone" } as const;
    expect(await runWorkflows(ctx, signal)).toBe(1);
    expect(send).toHaveBeenCalledWith({
      content: `<@&${OFFICER}> Ana missed Onyxia @everyone`,
      allowedMentions: { parse: [], roles: [OFFICER] },
    });
    expect(await listWorkflowRuns(test.db, G)).toMatchObject([{ username: "ana", problem: null }]);
    // The same member again within the minute: nothing.
    expect(await runWorkflows(ctx, signal)).toBe(0);
    expect(await runWorkflows(ctx, signal, Date.now() + 61_000)).toBe(1);
  });

  it("does nothing when a condition doesn't hold, another event happens, or staff paused it", async () => {
    const { guild, send } = world();
    await save([w({ conditions: [{ kind: "has_role", value: RAIDER }] })]);
    const signal = { event: "raid_missed", guild, userId: USER } as const;
    expect(await runWorkflows(ctx, signal)).toBe(0);
    expect(await runWorkflows(ctx, { ...signal, event: "boosts" })).toBe(0);
    await save([w({})]);
    resetWorkflows();
    const controls = new Controls();
    controls.set([{ area: "workflows", guildId: G, reason: "test" }]);
    expect(await runWorkflows({ ...ctx, controls }, signal)).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(await listWorkflowRuns(test.db, G)).toHaveLength(0);
  });

  it("gives a role for a while, and says why it won't give a staff role but still does the rest", async () => {
    const { guild, raw, dm } = world();
    await save([
      w({
        steps: [
          { kind: "give_role", roleId: OFFICER, hours: null },
          { kind: "give_role", roleId: RAIDER, hours: 24 },
          { kind: "dm", text: "Hi {name}" },
        ],
      }),
    ]);
    const now = Date.now();
    await runWorkflows(ctx, { event: "raid_missed", guild, userId: USER }, now);
    expect(raw.roles.add).toHaveBeenCalledTimes(1);
    expect(raw.roles.cache.has(RAIDER)).toBe(true);
    expect((await getTimedRole(test.db, G, USER, RAIDER))?.expiresAt.getTime()).toBe(
      now + 86_400_000,
    );
    expect(dm.mock.calls[0]?.[0].content).toBe("Hi Ana");
    expect((await listWorkflowRuns(test.db, G))[0]?.problem).toMatch(/can't manage @Officer/);
  });

  it("starts when a role arrives, but not when a workflow gave it", async () => {
    const { guild, member, send, raw } = world();
    await save([
      w({ steps: [{ kind: "give_role", roleId: RAIDER, hours: null }] }),
      w({ event: "role_given", arg: RAIDER }),
    ]);
    const before = { partial: false, premiumSince: null, roles: { cache: new Collection() } };
    await runWorkflows(ctx, { event: "raid_missed", guild, userId: USER });
    expect(raw.roles.cache.has(RAIDER)).toBe(true);
    await onMemberUpdate(ctx, before as unknown as GuildMember, member);
    expect(send).not.toHaveBeenCalled();
    // The same change by a person does start it.
    await onMemberUpdate(ctx, before as unknown as GuildMember, member);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("notes that someone who left can't be given anything, and still posts", async () => {
    const { guild, send } = world();
    await save([
      w({
        event: "case_made",
        arg: "ban",
        steps: [
          { kind: "post", channelId: CHANNEL, text: "{name}: {what}", pingRoleId: null },
          { kind: "dm", text: "bye" },
        ],
      }),
    ]);
    const gone = { guild, userId: "500000000000000009", username: "bo", what: "Spam" };
    expect(await runWorkflows(ctx, { ...gone, event: "case_made", arg: "warn" })).toBe(0);
    expect(await runWorkflows(ctx, { ...gone, event: "case_made", arg: "ban" })).toBe(1);
    expect(send.mock.calls[0]?.[0].content).toBe("bo: Spam");
    expect((await listWorkflowRuns(test.db, G))[0]?.problem).toBe("They had left the server.");
  });

  it("parks a wait, survives a restart, and finishes the later steps on the sweep", async () => {
    const { guild, send } = world();
    await save([
      w({
        steps: [
          { kind: "post", channelId: CHANNEL, text: "before", pingRoleId: null },
          { kind: "wait", minutes: 2 },
          { kind: "post", channelId: CHANNEL, text: "after {name}", pingRoleId: null },
        ],
      }),
    ]);
    const now = Date.now();
    expect(await runWorkflows(ctx, { event: "raid_missed", guild, userId: USER }, now)).toBe(1);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0].content).toBe("before");
    expect(await listWorkflowRuns(test.db, G)).toHaveLength(0);
    const client = { guilds: { cache: new Collection([[G, guild]]) } } as unknown as Client<true>;
    resetWorkflows();
    await sweepWorkflows(ctx, client, now + 60_000);
    expect(send).toHaveBeenCalledTimes(1);
    await sweepWorkflows(ctx, client, now + 2 * 60_000);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[1]?.[0].content).toBe("after Ana");
    expect(await listWorkflowRuns(test.db, G)).toHaveLength(1);
  });

  it("finds a newly proven account once, and runs at most 3 on Free", async () => {
    const { guild, raw } = world();
    await save([
      w({
        event: "account_linked",
        arg: "wow",
        steps: [{ kind: "give_role", roleId: RAIDER, hours: null }],
      }),
    ]);
    await upsertLink(test.db, {
      userId: USER,
      provider: "wow",
      accountId: "us:area-52:ana",
      displayName: "Ana",
      verified: true,
      source: "battlenet",
    });
    const client = { guilds: { cache: new Collection([[G, guild]]) } } as unknown as Client<true>;
    await sweepWorkflows(ctx, client);
    // Not shown in this server: not this server's business.
    expect(raw.roles.add).not.toHaveBeenCalled();
    await setRosterShare(test.db, G, USER, "ana", true);
    await sweepWorkflows(ctx, client);
    await sweepWorkflows(ctx, client, Date.now() + 5 * 60_000);
    expect(raw.roles.add).toHaveBeenCalledTimes(1);
    expect(await listWorkflowRuns(test.db, G)).toHaveLength(1);
    await save([w({}), w({}), w({}), w({})]);
    resetWorkflows();
    expect(await serverWorkflows(ctx, G)).toHaveLength(3);
  });
});
