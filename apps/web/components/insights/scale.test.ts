import { describe, expect, it } from "vitest";
import { change, compact, ghost, niceMax } from "./scale";

describe("chart scale", () => {
  it("tops out at a clean number that fits the tallest value", () => {
    expect([0, 3, 4, 5, 9, 10, 11, 37, 41, 180, 1284].map(niceMax)).toEqual([
      4, 4, 4, 6, 10, 10, 20, 40, 60, 200, 2000,
    ]);
  });
  it("writes ticks in full until they'd crowd the axis", () => {
    expect([0, 2000, 9999, 10_000, 1_500_000].map(compact)).toEqual([
      "0",
      "2,000",
      "9,999",
      "10K",
      "1.5M",
    ]);
  });
  it("has no percentage for a change from nothing", () => {
    expect(change(0, 5)).toBeNull();
    expect(change(200, 250)).toBe(25);
    expect(change(4, 1)).toBe(-75);
  });
  it("draws a ghost from edge to edge", () => {
    expect(ghost(700, 100)).toMatch(/^M0,72\.0C.*700\.0,24\.0$/);
  });
});
