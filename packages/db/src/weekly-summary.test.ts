import { describe, expect, it } from "vitest";
import { buildWeeklySummary } from "./weekly-summary";

describe("weekly summary builder", () => {
  it("writes the week's counts in Garrison's third person, with an Insights link", () => {
    const copy = buildWeeklySummary({
      guildName: "Nightwatch",
      joins: 1,
      messages: 240,
      raids: 2,
      supplies: 18,
      insightsUrl: "https://dash.example/servers/1/insights",
      plan: "pro",
    });
    expect(copy.title).toBe("This week on the server");
    expect(copy.lead).toBe("Nightwatch");
    expect(copy.facts).toEqual([
      { label: "Joins", value: "1 member" },
      { label: "Messages", value: "240 messages" },
      { label: "Raids run", value: "2 raids" },
      { label: "Supplies used", value: "18 supplies" },
    ]);
    expect(copy.body).toContain("Garrison counted the last seven days.");
    expect(copy.body).toContain("https://dash.example/servers/1/insights");
    expect(copy.teaser).toBeNull();
  });

  it("adds a Pro teaser on Free, and uses plurals for zero", () => {
    const copy = buildWeeklySummary({
      guildName: "  ",
      joins: 0,
      messages: 0,
      raids: 0,
      supplies: 0,
      insightsUrl: "https://dash.example/insights",
      plan: "free",
    });
    expect(copy.lead).toBe("this server");
    expect(copy.facts[0]?.value).toBe("0 members");
    expect(copy.teaser).toMatch(/Pro keeps a year of Insights/);
  });
});
