import type { QmEdit, QmOperation } from "@garrison/db";
import { describe, expect, it } from "vitest";
import type { ServerLayout } from "./discord";
import {
  currentVersion,
  draftValues,
  featureOn,
  itemValues,
  namedItems,
  planGroups,
  replyBlocks,
  starters,
  tookText,
} from "./qm-builder";

const EVERYONE = "900000000000000000";
const GOLD = "300000000000000002";
const layout: ServerLayout = {
  loose: [],
  categories: [
    {
      id: "100000000000000001",
      name: "Info",
      channels: [
        {
          id: "200000000000000001",
          name: "general",
          kind: "text",
          locked: true,
          topic: "Hi",
          slowmode: 5,
          overwrites: [
            { id: EVERYONE, allow: "0", deny: String((1n << 10n) | (1n << 11n)) },
            { id: GOLD, allow: String((1n << 10n) | (1n << 11n)), deny: "0" },
          ],
        },
      ],
    },
  ],
  roles: [
    { id: "300000000000000001", name: "Gold", color: 1, managed: false, permissions: "32768" },
    { id: GOLD, name: "Gold+", color: 2, managed: false },
  ],
};
const op = (o: Partial<QmOperation>): QmOperation => ({
  kind: "create_text_channel",
  ref: "x",
  name: "x",
  parent: null,
  topic: null,
  slowmodeSeconds: null,
  userLimit: null,
  privateTo: [],
  color: null,
  hoist: false,
  mentionable: false,
  ...o,
});
const edits: QmEdit[] = [
  { kind: "edit_channel", id: "200000000000000001", was: "general", name: "lounge", topic: "Chat" },
  { kind: "delete_role", id: "300000000000000001", was: "Gold" },
];

describe("a reply's text", () => {
  const items = namedItems(layout, { plan: [op({ ref: "a", name: "clips" })], edits });

  it("splits paragraphs and lists, with the server's own names marked", () => {
    const blocks = replyBlocks(
      "**Done.** Added #clips.\n- Renamed #general to #lounge\n- @Gold+ stays, @Gold goes\n\n1. Apply it",
      items,
    );
    expect(blocks.map((b) => b.t)).toEqual(["p", "list", "list"]);
    expect(blocks[0]).toEqual({
      t: "p",
      lines: [
        [
          { t: "bold", text: "Done." },
          { t: "text", text: " Added " },
          { t: "item", item: { kind: "channel", name: "clips", state: "new" } },
          { t: "text", text: "." },
        ],
      ],
    });
    const list = blocks[1];
    if (list?.t !== "list") throw new Error("list");
    expect(list.items[1]).toEqual([
      { t: "item", item: { kind: "role", name: "Gold+" } },
      { t: "text", text: " stays, " },
      { t: "item", item: { kind: "role", name: "Gold", state: "gone" } },
      { t: "text", text: " goes" },
    ]);
    expect(blocks[2]).toMatchObject({ ordered: true });
  });

  it("leaves names it doesn't know, longer words and HTML as text", () => {
    const [p] = replyBlocks("#general-chat <b>#nope</b> costs $1 **", items);
    expect(p).toEqual({
      t: "p",
      lines: [[{ t: "text", text: "#general-chat <b>#nope</b> costs $1 **" }]],
    });
  });
});

describe("the draft's card", () => {
  it("groups by where the panel shows it, deletions first", () => {
    const groups = planGroups({
      plan: [
        op({ ref: "a", name: "clips" }),
        op({ ref: "r", kind: "create_role", name: "Raider" }),
      ],
      edits,
      orders: [],
      settings: [{ module: "ranks", field: "enabled", from: false, to: true }],
      posts: [],
      writes: [],
    });
    expect(groups).toEqual([
      expect.objectContaining({
        tab: "channels",
        names: ["#clips", "#lounge"],
        added: 1,
        changed: 1,
      }),
      expect.objectContaining({ tab: "roles", names: ["@Gold", "@Raider"], added: 1, deleted: 1 }),
      expect.objectContaining({ tab: "modules", names: ["Leveling"], changed: 1 }),
    ]);
  });
});

describe("an item's editor", () => {
  it("starts from Discord, with the draft on top", () => {
    const v = itemValues(layout, EVERYONE, { plan: [op({ ref: "a", name: "clips" })], edits }, {});
    expect(v["200000000000000001"]).toMatchObject({
      name: "lounge",
      topic: "Chat",
      slowmodeSeconds: 5,
      parent: "100000000000000001",
      access: { privateTo: [GOLD], readOnly: true, posters: [GOLD] },
      touched: true,
      gone: false,
    });
    expect(v["300000000000000001"]).toMatchObject({ gone: true, permissions: ["attach_files"] });
    expect(v["new:a"]).toMatchObject({ target: "a", isNew: true, type: "text" });
  });
});

describe("features and starters", () => {
  it("offers what's off, never what's on", () => {
    const values = { automod: { enabled: true }, tickets: { staffRoleIds: [GOLD] } };
    const texts = starters(values).map((s) => s.text);
    expect(texts).toHaveLength(4);
    expect(texts).not.toContain("Block spam and scam links");
    expect(texts).not.toContain("Set up support tickets");
    expect(texts.at(-1)).toBe("What's missing on my server?");
  });

  it("reads a feature as the draft leaves it", () => {
    const values = { ranks: { enabled: false } };
    const next = draftValues(values, [
      { module: "ranks", field: "enabled", from: false, to: true },
    ]);
    expect(featureOn("ranks", next)).toBe(true);
    expect(featureOn("ranks", values)).toBe(false);
  });

  it("says how long a reply took", () => {
    expect(tookText(14_200)).toBe("14 s");
    expect(tookText(80_000)).toBe("1 min 20 s");
    expect(tookText(-5)).toBeNull();
  });
});

describe("currentVersion", () => {
  const b = (version: number, status: "pending" | "cancelled", error: string | null = null) => ({
    id: `b${version}`,
    version,
    status,
    error,
  });
  it("follows a draft through the versions that replaced it", () => {
    const all = [
      b(1, "cancelled", "Replaced by v2."),
      b(2, "cancelled", "Replaced by v3."),
      b(3, "pending"),
      b(4, "cancelled", "Discarded."),
    ];
    expect(currentVersion(all[0], all)).toBe("b3");
    expect(currentVersion(all[3], all)).toBe("b4");
    expect(currentVersion(undefined, all)).toBeUndefined();
    // A version that's no longer in the list leads nowhere.
    expect(currentVersion(all[0], [all[0]!])).toBeUndefined();
  });
});
