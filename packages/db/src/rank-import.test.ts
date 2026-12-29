import { describe, expect, it } from "vitest";
import {
  defaultImportMode,
  mapImportedRow,
  mapImportedRows,
  parseImportCsv,
  parseLurkrExport,
  parseMee6LeaderboardPage,
  xpToReachLevel,
} from "./rank-import";
import { levelForXp } from "./repo/ranks";

const A = "700000000000000001";
const B = "700000000000000002";

describe("xp mapping", () => {
  it("puts a level at the start of that level on Garrison's curve", () => {
    expect(xpToReachLevel(0)).toBe(0);
    expect(xpToReachLevel(1)).toBe(100);
    expect(xpToReachLevel(2)).toBe(255);
    expect(levelForXp(xpToReachLevel(10)).level).toBe(10);
    expect(levelForXp(xpToReachLevel(10)).intoLevel).toBe(0);
  });

  it("keeps MEE6 XP, because MEE6 uses the same curve", () => {
    const mapped = mapImportedRow(
      { userId: A, username: "kel", sourceLevel: 2, sourceXp: 300, messages: 12 },
      "mee6",
      "keep_xp",
    );
    expect(mapped).toMatchObject({ xp: 300, level: 2 });
    expect(defaultImportMode("mee6")).toBe("keep_xp");
  });

  it("maps a Lurkr or CSV level onto Garrison's curve, not the source XP", () => {
    const mapped = mapImportedRow(
      { userId: A, username: "kel", sourceLevel: 5, sourceXp: 99_999, messages: 40 },
      "lurkr",
      "keep_levels",
    );
    expect(mapped?.level).toBe(5);
    expect(mapped?.xp).toBe(xpToReachLevel(5));
    expect(mapped?.xp).not.toBe(99_999);
  });

  it("keep_xp stores the source XP and lets Garrison's curve set the level", () => {
    const mapped = mapImportedRow(
      { userId: B, username: "taz", sourceLevel: 20, sourceXp: 100, messages: null },
      "csv",
      "keep_xp",
    );
    expect(mapped).toMatchObject({ xp: 100, level: 1 });
  });
});

describe("import parsers", () => {
  it("reads the documented CSV header and skips bad rows", () => {
    const parsed = parseImportCsv(
      "user_id,username,level,xp\n700000000000000001,kel,4,900\nnot-an-id,nope,1,10\n700000000000000002,taz,2,\n",
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows.map((r) => r.userId)).toEqual([A, B]);
    expect(parsed.skipped).toBe(1);
    expect(parsed.rows[0]).toMatchObject({ sourceLevel: 4, sourceXp: 900, username: "kel" });
  });

  it("refuses a CSV without a user id or a level/xp column", () => {
    expect(parseImportCsv("name,score\nkel,10\n").ok).toBe(false);
    expect(parseImportCsv("user_id,username\n700000000000000001,kel\n").ok).toBe(false);
  });

  it("reads Lurkr's documented export", () => {
    const parsed = parseLurkrExport({
      levels: [
        {
          level: 7,
          messageCount: 80,
          userId: A,
          xp: 12_000,
          user: { username: "kel", discriminator: "0", avatar: null },
        },
      ],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.rows[0]).toMatchObject({
      userId: A,
      sourceLevel: 7,
      sourceXp: 12_000,
      messages: 80,
    });
  });

  it("reads a MEE6 leaderboard page", () => {
    const parsed = parseMee6LeaderboardPage({
      players: [{ id: A, username: "kel", level: 11, xp: 7005, message_count: 350 }],
    });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(mapImportedRows(parsed.rows, "mee6", "keep_xp")[0]).toMatchObject({
      xp: 7005,
      level: 11,
    });
  });
});
