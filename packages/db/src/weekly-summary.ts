/**
 * Weekly owner summary: the card text Garrison posts. Pure, so tests don't need Discord.
 * Third person, same as the rest of Garrison's replies.
 */

export interface WeeklySummaryInput {
  guildName: string;
  joins: number;
  messages: number;
  raids: number;
  supplies: number;
  insightsUrl: string;
  /** Free servers see a Pro teaser; Pro and Agency don't. */
  plan: "free" | "pro";
}

export interface WeeklySummaryCopy {
  title: string;
  status: string;
  lead: string;
  facts: { label: string; value: string }[];
  body: string;
  teaser: string | null;
}

const n = (value: number, one: string, many: string) =>
  `${value.toLocaleString("en-US")} ${value === 1 ? one : many}`;

/** The week's counts as a card: joins, messages, raids run and supplies used, plus Insights. */
export function buildWeeklySummary(input: WeeklySummaryInput): WeeklySummaryCopy {
  const name = input.guildName.trim() || "this server";
  return {
    title: "This week on the server",
    status: "Weekly summary",
    lead: name,
    facts: [
      { label: "Joins", value: n(input.joins, "member", "members") },
      { label: "Messages", value: n(input.messages, "message", "messages") },
      { label: "Raids run", value: n(input.raids, "raid", "raids") },
      { label: "Supplies used", value: n(input.supplies, "supply", "supplies") },
    ],
    body: `Garrison counted the last seven days. Full charts are on Insights: ${input.insightsUrl}`,
    teaser:
      input.plan === "free"
        ? "Pro keeps a year of Insights instead of 30 days, and can download every day as a spreadsheet."
        : null,
  };
}
