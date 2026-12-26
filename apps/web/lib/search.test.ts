import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({ searchMembers: vi.fn(), searchCases: vi.fn() }));
vi.mock("./db", () => ({ getDb: async () => ({}) }));
vi.mock("@garrison/db", async (real) => ({ ...(await real<object>()), ...db }));

import type { ResolvedAccess } from "@garrison/db";
import { searchServer } from "./search";

const G = "100000000000000001";
const find = async (access: ResolvedAccess | null, q: string | null) =>
  new Map(
    (await searchServer({ guildId: G, access, q, limit: 5 })).map((g) => [
      g.name,
      g.hits.map((h) => h.title),
    ]),
  );
/** Someone in an access group. */
const group = (areas: ResolvedAccess["areas"]): ResolvedAccess => ({
  areas,
  switches: [],
  level: null,
  groups: ["Helpers"],
});

describe("searchServer", () => {
  beforeEach(() => {
    db.searchMembers.mockReset().mockResolvedValue([{ userId: "2", name: "Mika", level: null }]);
    db.searchCases
      .mockReset()
      .mockResolvedValue([{ caseNumber: 2, action: "warn", targetTag: "Mika", reason: null }]);
  });

  it("finds members and cases for a manager", async () => {
    const found = await find(null, "mika");
    expect(found.get("Members")).toEqual(["Mika"]);
    expect(found.get("Cases")).toEqual(["#2 warn, Mika"]);
  });

  it("never asks for cases or members a group can't open", async () => {
    const found = await find(group({ spoils: "edit" }), "mika");
    expect(found.size).toBe(0);
    expect(db.searchCases).not.toHaveBeenCalled();
    expect(db.searchMembers).not.toHaveBeenCalled();
  });

  it("offers a group only its pages, and actions only where it can edit", async () => {
    const found = await find(group({ spoils: "edit", dispatch: "view" }), null);
    expect(found.get("Do something")).toEqual(["Start a giveaway"]);
    expect(found.get("Go to")?.sort()).toEqual(["Giveaways", "Help", "Messages", "Overview"]);
  });

  it("lists every page in the menu for a manager", async () => {
    const pages = (await find(null, null)).get("Go to") ?? [];
    for (const p of ["Tickets", "Applications", "Starboard", "Fun", "Utilities", "Plan"])
      expect(pages).toContain(p);
  });
});
