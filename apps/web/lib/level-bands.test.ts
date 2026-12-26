import { describe, expect, it } from "vitest";
import { bandName, levelBands } from "./level-bands";

const counts = [
  { level: 0, members: 40 },
  { level: 4, members: 10 },
  { level: 5, members: 6 },
  { level: 22, members: 2 },
];

describe("levelBands", () => {
  it("starts a band at each reward level and counts everyone once", () => {
    const bands = levelBands(counts, [
      { level: 15, roleId: "b" },
      { level: 5, roleId: "a" },
    ]);
    expect(bands).toEqual([
      { from: 0, to: 4, roleId: null, members: 50 },
      { from: 5, to: 14, roleId: "a", members: 6 },
      { from: 15, to: null, roleId: "b", members: 2 },
    ]);
    expect(bands.map(bandName)).toEqual(["Levels 0 to 4", "Levels 5 to 14", "Level 15 and up"]);
  });

  it("uses round levels without rewards, up to the top member", () => {
    expect(levelBands(counts, []).map((b) => [b.from, b.members])).toEqual([
      [0, 50],
      [5, 6],
      [10, 0],
      [20, 2],
    ]);
  });

  it("puts a level 0 reward on the first band", () => {
    expect(levelBands(counts, [{ level: 0, roleId: "z" }])).toEqual([
      { from: 0, to: null, roleId: "z", members: 58 },
    ]);
  });
});
