import { describe, expect, it } from "vitest";
import type { BotContext } from "../../commands/types.js";
import { suppliesButtons, suppliesMessage } from "./service.js";

const ctx = { appUrl: "https://dash.example.com" } as BotContext;
const free = {
  tier: "free" as const,
  pool: 100,
  perPerson: true,
  shared: false,
  resetsAt: new Date("2027-01-01T00:00:00Z"),
};
const pro = { ...free, tier: "pro" as const, pool: 2000, perPerson: false };

describe("out of supplies", () => {
  it("tells a Free server where to buy a pack and that Pro has more", () => {
    const text = suppliesMessage(free, "https://dash.example.com/servers/1/plan#supplies");
    expect(text).toContain("Buy a supply pack");
    expect(text).toContain("Garrison Pro");
  });

  it("puts Buy a pack and See Pro on a Free server, and only Buy a pack on Pro", () => {
    const freeButtons = suppliesButtons(ctx, "1", free).map((b) => b.toJSON());
    expect(freeButtons.map((b) => ("label" in b ? b.label : ""))).toEqual([
      "Buy a pack",
      "See Pro",
    ]);
    expect(freeButtons.map((b) => ("url" in b ? b.url : ""))).toEqual([
      "https://dash.example.com/servers/1/plan#supplies",
      "https://dash.example.com/servers/1/plan",
    ]);
    expect(suppliesButtons(ctx, "1", pro).map((b) => b.toJSON())).toHaveLength(1);
    expect(suppliesButtons({} as BotContext, "1", free)).toEqual([]);
  });
});
