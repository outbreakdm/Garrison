import { describe, expect, it } from "vitest";
import { groupLinks, wowSource } from "./link-groups";

const link = (id: string, provider: string, accountId: string, level?: number) => ({
  id,
  provider,
  accountId,
  displayName: id,
  verified: true,
  details: level === undefined ? {} : { level },
});

describe("linked accounts, grouped", () => {
  it("keeps WoW characters together by version and region, highest level first", () => {
    const groups = groupLinks([
      link("steam-a", "steam", "1"),
      link("steam-b", "steam", "2"),
      link("alt", "wow", "us:area-52:alt", 20),
      link("main", "wow", "us:area-52:main", 80),
      link("old", "wow", "classic:us:whitemane:old", 60),
    ]);
    expect(groups.map((g) => [g.key, g.links.map((l) => l.id)])).toEqual([
      ["steam-a", ["steam-a"]],
      ["steam-b", ["steam-b"]],
      ["wow:retail:us", ["main", "alt"]],
      ["wow:classic:us", ["old"]],
    ]);
    expect(groups[3]?.wow?.label).toBe("Classic US");
  });

  it("reads the version and region from an account ID", () => {
    expect(wowSource("eu:draenor:x")).toMatchObject({ flavor: "retail", region: "eu" });
    expect(wowSource("forever:us:a-b")).toMatchObject({ flavor: "forever", region: "us" });
  });
});
