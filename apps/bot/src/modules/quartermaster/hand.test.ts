import { type QmOperation, qmChargedChanges } from "@garrison/db";
import { describe, expect, it } from "vitest";
import {
  applyHandChange,
  type HandDraft,
  handChannelName,
  keepHandChanges,
  MAX_HAND_CHANGES,
  withModuleSettings,
} from "./hand.js";
import type { ServerSnapshot } from "./plan.js";

const CAT_INFO = "100000000000000001";
const CAT_GAMES = "100000000000000002";
const GENERAL = "200000000000000001";
const RULES = "200000000000000002";
const LOBBY = "200000000000000003";
const MEMBERS = "300000000000000001";
const MODS = "300000000000000002";

const server: ServerSnapshot = {
  everyoneId: "900000000000000000",
  categories: [
    { id: CAT_INFO, name: "Info" },
    { id: CAT_GAMES, name: "Games" },
  ],
  roles: [
    { id: MODS, name: "Mods", managed: false, movable: false },
    { id: MEMBERS, name: "Members", managed: false, movable: true },
    { id: "300000000000000003", name: "Gamers", managed: false, movable: true },
  ],
  channels: [
    { id: RULES, name: "📜-rules", parentId: CAT_INFO, kind: "text" },
    { id: GENERAL, name: "general", parentId: CAT_INFO, kind: "text" },
    { id: LOBBY, name: "Lobby", parentId: CAT_GAMES, kind: "voice" },
  ],
  channelCount: 5,
  roleCount: 4,
};

const none: HandDraft = { plan: [], edits: [], orders: [] };
const newChannel: QmOperation = {
  kind: "create_text_channel",
  ref: "clips",
  name: "clips",
  parent: CAT_GAMES,
  topic: null,
  slowmodeSeconds: null,
  userLimit: null,
  privateTo: [],
  readOnly: false,
  posters: [],
  color: null,
  hoist: false,
  mentionable: false,
  permissions: [],
} as unknown as QmOperation;

const ok = (r: ReturnType<typeof applyHandChange>) => {
  if (!r.ok) throw new Error(r.error);
  return r;
};

describe("hand changes in the Your server panel", () => {
  it("renames an existing channel as a free hand edit, and keeps emoji", () => {
    const r = ok(
      applyHandChange(none, { change: "rename", target: RULES, name: "📜 Server Rules" }, server),
    );
    expect(r.edits).toEqual([
      { kind: "edit_channel", id: RULES, was: "📜-rules", by: "admin", name: "📜-server-rules" },
    ]);
    expect(qmChargedChanges({ ...r, settings: [], posts: [] })).toBe(0);
  });

  it("drops the edit when the name goes back to what it is", () => {
    const once = ok(
      applyHandChange(none, { change: "rename", target: GENERAL, name: "chat" }, server),
    );
    const back = ok(
      applyHandChange(once, { change: "rename", target: GENERAL, name: "general" }, server),
    );
    expect(back.edits).toEqual([]);
  });

  it("renames on top of the AI's edit without making it free", () => {
    const draft: HandDraft = {
      ...none,
      edits: [{ kind: "edit_channel", id: GENERAL, was: "general", topic: "Say hi" }],
    };
    const r = ok(
      applyHandChange(draft, { change: "rename", target: GENERAL, name: "lounge" }, server),
    );
    expect(r.edits).toEqual([
      { kind: "edit_channel", id: GENERAL, was: "general", topic: "Say hi", name: "lounge" },
    ]);
  });

  it("renames something the draft makes by changing it in the plan", () => {
    const r = ok(
      applyHandChange(
        { ...none, plan: [newChannel] },
        { change: "rename", target: "clips", name: "Highlights" },
        server,
      ),
    );
    expect(r.plan[0]?.name).toBe("highlights");
    expect(r.edits).toEqual([]);
  });

  it("won't rename a staff role, or something the draft deletes", () => {
    expect(
      applyHandChange(none, { change: "rename", target: MODS, name: "Staff" }, server),
    ).toMatchObject({ ok: false, error: expect.stringContaining("Server Settings") });
    const deleting: HandDraft = {
      ...none,
      edits: [{ kind: "delete_channel", id: GENERAL, was: "general" }],
    };
    expect(
      applyHandChange(deleting, { change: "rename", target: GENERAL, name: "x" }, server).ok,
    ).toBe(false);
  });

  it("moves a channel to another category, and back again drops the edit", () => {
    const moved = ok(
      applyHandChange(none, { change: "move", target: GENERAL, parent: CAT_GAMES }, server),
    );
    expect(moved.edits).toEqual([
      { kind: "edit_channel", id: GENERAL, was: "general", by: "admin", parent: CAT_GAMES },
    ]);
    const back = ok(
      applyHandChange(moved, { change: "move", target: GENERAL, parent: CAT_INFO }, server),
    );
    expect(back.edits).toEqual([]);
  });

  it("takes a moved channel out of its old category's order", () => {
    const ordered = ok(
      applyHandChange(
        none,
        { change: "order", scope: "channels", parent: CAT_INFO, items: [GENERAL, RULES] },
        server,
      ),
    );
    const moved = ok(
      applyHandChange(ordered, { change: "move", target: GENERAL, parent: CAT_GAMES }, server),
    );
    // One item left isn't an order anymore.
    expect(moved.orders).toEqual([]);
  });

  it("puts a list in a new order, replacing an earlier order of that list", () => {
    const one = ok(
      applyHandChange(
        none,
        { change: "order", scope: "categories", parent: null, items: [CAT_GAMES, CAT_INFO] },
        server,
      ),
    );
    expect(one.orders).toEqual([
      {
        scope: "categories",
        parent: null,
        items: [CAT_GAMES, CAT_INFO],
        names: ["Games", "Info"],
        by: "admin",
      },
    ]);
    const two = ok(
      applyHandChange(
        one,
        { change: "order", scope: "categories", parent: null, items: [CAT_INFO, CAT_GAMES] },
        server,
      ),
    );
    expect(two.orders).toHaveLength(1);
    expect(two.orders[0]?.items).toEqual([CAT_INFO, CAT_GAMES]);
  });

  it("orders only roles Garrison may move, and channels in that category", () => {
    expect(
      applyHandChange(
        none,
        { change: "order", scope: "roles", parent: null, items: [MEMBERS, MODS] },
        server,
      ).ok,
    ).toBe(false);
    expect(
      applyHandChange(
        none,
        { change: "order", scope: "channels", parent: CAT_INFO, items: [GENERAL, LOBBY] },
        server,
      ).ok,
    ).toBe(false);
    // A channel the draft makes there counts as one of that category's.
    expect(
      applyHandChange(
        { ...none, plan: [newChannel] },
        { change: "order", scope: "channels", parent: CAT_GAMES, items: ["clips", LOBBY] },
        server,
      ).ok,
    ).toBe(true);
  });

  it("caps the hand changes one draft carries", () => {
    let d: HandDraft = none;
    const roles = Array.from({ length: MAX_HAND_CHANGES + 1 }, (_, i) => ({
      id: `4000000000000${String(i).padStart(5, "0")}`,
      name: `Role ${i}`,
      managed: false,
      movable: true,
    }));
    const big = { ...server, roles };
    for (const r of roles.slice(0, MAX_HAND_CHANGES))
      d = ok(applyHandChange(d, { change: "rename", target: r.id, name: `${r.name} x` }, big));
    const last = roles.at(-1);
    expect(
      applyHandChange(d, { change: "rename", target: last?.id ?? "", name: "y" }, big),
    ).toMatchObject({ ok: false, error: expect.stringContaining(String(MAX_HAND_CHANGES)) });
  });

  it("catches up with a rename made in Discord when the change is kept", () => {
    const draft: HandDraft = {
      ...none,
      edits: [
        { kind: "edit_channel", id: GENERAL, was: "old-general", name: "lounge", by: "admin" },
      ],
    };
    // Keep: the same change again, now made against the name the channel has today.
    const kept = ok(
      applyHandChange(draft, { change: "rename", target: GENERAL, name: "lounge" }, server),
    );
    expect(kept.edits[0]).toMatchObject({ was: "general", name: "lounge" });
  });

  it("cleans text channel names the way Discord takes them", () => {
    expect(handChannelName("  Patch Notes!! ")).toBe("patch-notes");
    expect(handChannelName("🎮 LFG — Ranked")).toBe("🎮-lfg-ranked");
  });
});

describe("an AI redraft keeps hand changes", () => {
  const hand = {
    edits: [
      {
        kind: "edit_channel" as const,
        id: GENERAL,
        was: "general",
        name: "lounge",
        by: "admin" as const,
      },
    ],
    orders: [
      {
        scope: "categories" as const,
        parent: null,
        items: [CAT_GAMES, CAT_INFO],
        names: ["Games", "Info"],
        by: "admin" as const,
      },
    ],
  };

  it("adds them back, the hand's name winning over the AI's", () => {
    const next = {
      plan: [],
      edits: [
        { kind: "edit_channel" as const, id: GENERAL, was: "general", name: "chat", topic: "Hi" },
      ],
      orders: [
        { scope: "categories" as const, parent: null, items: [CAT_INFO, CAT_GAMES], names: [] },
      ],
    };
    const kept = keepHandChanges(hand, next);
    expect(kept.edits).toEqual([
      { kind: "edit_channel", id: GENERAL, was: "general", name: "lounge", topic: "Hi" },
    ]);
    expect(kept.orders).toEqual(hand.orders);
  });

  it("drops what the redraft deletes or no longer makes", () => {
    const next = {
      plan: [],
      edits: [{ kind: "delete_channel" as const, id: GENERAL, was: "general" }],
      orders: [],
    };
    const withRef = {
      ...hand,
      orders: [{ ...hand.orders[0], items: ["newcat", CAT_INFO] } as (typeof hand.orders)[0]],
    };
    const kept = keepHandChanges(withRef, next);
    expect(kept.edits).toEqual(next.edits);
    expect(kept.orders).toEqual([]);
  });
});

describe("adding, setting up and deleting by hand", () => {
  const plus = (d: HandDraft, c: Parameters<typeof applyHandChange>[1], now = {}) =>
    ok(applyHandChange(d, c, server, now));

  it("adds channels, categories and roles for free, and sets them up", () => {
    let d = plus(none, { change: "create", kind: "create_category", name: "Raids", parent: null });
    const cat = d.plan[0]?.ref as string;
    d = plus(d, { change: "create", kind: "create_text_channel", name: "Sign Ups!", parent: cat });
    d = plus(d, { change: "create", kind: "create_role", name: "Raider", parent: null });
    const [, ch, role] = d.plan;
    expect(ch).toMatchObject({ name: "sign-ups", parent: cat, by: "admin" });
    d = plus(d, {
      change: "set",
      target: ch?.ref as string,
      fields: {
        name: "raid-signups",
        topic: "Weekly raids",
        slowmodeSeconds: 30,
        access: { privateTo: [role?.ref as string], readOnly: false, posters: [MEMBERS] },
      },
    });
    expect(d.plan[1]).toMatchObject({
      name: "raid-signups",
      topic: "Weekly raids",
      slowmodeSeconds: 30,
      privateTo: [role?.ref],
      posters: [],
    });
    expect(qmChargedChanges({ ...d, settings: [], posts: [] })).toBe(0);
  });

  it("sets an existing item, and forgets a change set back to how it is now", () => {
    const now = { topic: "Hello", slowmodeSeconds: 0 };
    const d = plus(none, { change: "set", target: GENERAL, fields: { topic: "Raid chat" } }, now);
    expect(d.edits).toEqual([
      { kind: "edit_channel", id: GENERAL, was: "general", topic: "Raid chat", by: "admin" },
    ]);
    expect(
      plus(d, { change: "set", target: GENERAL, fields: { topic: "Hello" } }, now).edits,
    ).toEqual([]);
  });

  it("refuses what an item can't have, and staff roles", () => {
    const set = (target: string, fields: object) =>
      applyHandChange(none, { change: "set", target, fields }, server);
    expect(set(LOBBY, { topic: "No" }).ok).toBe(false);
    expect(set(GENERAL, { userLimit: 5 }).ok).toBe(false);
    expect(set(GENERAL, { slowmodeSeconds: 99_999 }).ok).toBe(false);
    expect(set(MODS, { color: 1 }).ok).toBe(false);
    expect(
      set(GENERAL, { access: { privateTo: ["999999999999999999"], readOnly: false, posters: [] } })
        .ok,
    ).toBe(false);
  });

  it("deletes with a way back, never what's protected or in use", () => {
    const d = plus(none, { change: "delete", target: GENERAL });
    expect(d.edits).toEqual([{ kind: "delete_channel", id: GENERAL, was: "general", by: "admin" }]);
    expect(plus(d, { change: "keep", target: GENERAL }).edits).toEqual([]);
    const held = { ...server, protectedChannels: { [GENERAL]: "Discord needs it." } };
    expect(applyHandChange(none, { change: "delete", target: GENERAL }, held)).toMatchObject({
      ok: false,
      error: expect.stringContaining("Discord needs it."),
    });
    expect(applyHandChange(none, { change: "delete", target: MODS }, server).ok).toBe(false);
    // New clips goes in Games, so Games can't go.
    expect(
      applyHandChange(
        { ...none, plan: [newChannel] },
        { change: "delete", target: CAT_GAMES },
        server,
      ).ok,
    ).toBe(false);
  });

  it("an AI redraft can take a hand deletion back, and leaves hand items free", () => {
    const made = plus(none, {
      change: "create",
      kind: "create_role",
      name: "Raider",
      parent: null,
    });
    const before = plus(made, { change: "delete", target: GENERAL });
    const setting = { module: "ranks" as const, field: "enabled", from: false, to: true };
    const next = {
      plan: before.plan.map(({ by: _, ...o }) => o),
      edits: [],
      orders: [],
      settings: [setting],
    };
    const kept = keepHandChanges({ ...before, settings: [{ ...setting, by: "admin" }] }, next);
    expect(kept.edits).toEqual([]);
    expect(kept.plan[0]?.by).toBe("admin");
    expect(kept.settings[0]?.by).toBe("admin");
    expect(qmChargedChanges({ ...kept, posts: [] })).toBe(0);
  });

  it("marks only the settings set by hand as free", () => {
    const ai = { module: "ranks" as const, field: "enabled", from: false, to: true };
    const hand = { module: "ranks" as const, field: "voiceXp", from: false, to: true };
    expect(withModuleSettings([ai], "ranks", [ai, hand], ["voiceXp"])).toEqual([
      ai,
      { ...hand, by: "admin" },
    ]);
  });
});
