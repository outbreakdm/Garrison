import type { MemberReport } from "@garrison/db";
import { describe, expect, it } from "vitest";
import { cardMessage, cardTexts } from "../../lib/card.js";
import { reportCard } from "./reports.js";

const open: MemberReport = {
  id: "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee",
  guildId: "1",
  reporterId: "2",
  reporterTag: "ana",
  targetId: "3",
  targetTag: "bo",
  channelId: "4",
  messageId: "5",
  snippet: "buy gold",
  reason: "Spam",
  status: "open",
  caseNumber: null,
  handledBy: null,
  handledAt: null,
  staffChannelId: null,
  staffMessageId: null,
  createdAt: new Date("2026-12-29T00:00:00Z"),
};

describe("report cards", () => {
  it("offers dismiss, delete, warn and timeout while a report is open", () => {
    const card = reportCard(open);
    expect(card.title).toBe("Report · bo");
    expect(card.actions?.map((b) => b.toJSON())).toMatchObject([
      { custom_id: "rp:dismiss:aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee", label: "Dismiss" },
      { label: "Delete message" },
      { label: "Warn" },
      { label: "Time out" },
    ]);
    expect(cardTexts(cardMessage(card)).join("\n")).toContain("Spam");
  });

  it("drops the buttons once staff have handled it", () => {
    const card = reportCard({ ...open, status: "dismissed" });
    expect(card.actions).toEqual([]);
    expect(card.status).toBe("Dismissed");
  });
});
