import { describe, expect, it } from "vitest";
import {
  applyConfirmedWinner,
  drawRoundRobin,
  drawSingleElim,
  nextPowerOfTwo,
  roundRobinStandings,
} from "./bracket";

const ids = (n: number) => Array.from({ length: n }, (_, i) => `e${i + 1}`);

describe("single elimination", () => {
  it("pads to a power of two and gives byes to the top seeds", () => {
    expect(nextPowerOfTwo(5)).toBe(8);
    const drawn = drawSingleElim(ids(5));
    const first = drawn.filter((m) => m.round === 1);
    expect(first).toHaveLength(4);
    expect(first.filter((m) => m.status === "bye")).toHaveLength(3);
    expect(first.find((m) => m.homeId === "e1")?.status).toBe("bye");
    expect(drawn.filter((m) => m.round === 2)).toHaveLength(2);
    expect(drawn.filter((m) => m.round === 3)).toHaveLength(1);
    const semis = drawn.filter((m) => m.round === 2);
    expect(semis.some((m) => m.homeId === "e1" || m.awayId === "e1")).toBe(true);
  });

  it("advances a confirmed winner into the next match and names a champion", () => {
    let matches = drawSingleElim(ids(4));
    const first = matches.find((m) => m.round === 1 && m.slot === 0);
    expect(first?.homeId && first.awayId).toBeTruthy();
    const winner = first?.homeId as string;
    const step = applyConfirmedWinner("single_elim", matches, 1, 0, winner);
    expect(step.ok).toBe(true);
    if (!step.ok) return;
    matches = step.matches;
    expect(matches.find((m) => m.round === 2 && m.slot === 0)?.homeId).toBe(winner);

    const other = matches.find((m) => m.round === 1 && m.slot === 1);
    const second = applyConfirmedWinner("single_elim", matches, 1, 1, other?.homeId as string);
    expect(second.ok).toBe(true);
    if (!second.ok) return;
    matches = second.matches;
    const final = matches.find((m) => m.round === 2 && m.slot === 0);
    expect(final?.homeId && final.awayId).toBeTruthy();
    const done = applyConfirmedWinner("single_elim", matches, 2, 0, final?.homeId as string);
    expect(done.ok).toBe(true);
    if (!done.ok) return;
    expect(done.championId).toBe(final?.homeId);
  });

  it("refuses a winner who isn't in the match", () => {
    const matches = drawSingleElim(ids(2));
    expect(applyConfirmedWinner("single_elim", matches, 1, 0, "nobody").ok).toBe(false);
  });
});

describe("round robin", () => {
  it("pairs everyone once and gives a bye when the count is odd", () => {
    const even = drawRoundRobin(ids(4));
    expect(even).toHaveLength(6);
    expect(even.every((m) => m.status === "pending")).toBe(true);
    const odd = drawRoundRobin(ids(3));
    expect(odd.filter((m) => m.status === "bye")).toHaveLength(3);
    expect(odd.filter((m) => m.status === "pending")).toHaveLength(3);
  });

  it("ranks by wins after every match is confirmed", () => {
    let matches = drawRoundRobin(ids(3));
    for (const m of matches.filter((x) => x.status === "pending")) {
      const step = applyConfirmedWinner(
        "round_robin",
        matches,
        m.round,
        m.slot,
        m.homeId as string,
      );
      expect(step.ok).toBe(true);
      if (step.ok) matches = step.matches;
    }
    const table = roundRobinStandings(matches);
    expect(table[0]?.wins).toBeGreaterThanOrEqual(table[1]?.wins ?? 0);
    const last = applyConfirmedWinner(
      "round_robin",
      matches,
      matches[0]?.round ?? 1,
      matches[0]?.slot ?? 0,
      matches[0]?.homeId as string,
    );
    expect(last.ok).toBe(false);
  });
});
