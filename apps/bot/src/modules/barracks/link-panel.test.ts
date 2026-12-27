import type { LinkedAccount } from "@garrison/db";
import { describe, expect, it } from "vitest";
import { cardMessage, cardTexts } from "../../lib/card.js";
import { linkCard } from "./link-panel.js";

const account = (id: string, provider: string, accountId: string, details = {}) =>
  ({
    id,
    provider,
    accountId,
    displayName: id,
    verified: provider !== "osrs",
    source: "discord",
    details,
  }) as unknown as LinkedAccount;
const texts = (card: ReturnType<typeof linkCard>) => cardTexts(cardMessage(card)).join("\n");

describe("the /link panel", () => {
  it("offers only ways to add when nothing is linked", () => {
    const t = texts(linkCard([], false, { appUrl: "https://dash.test/" }));
    expect(t).toContain("Nothing linked yet");
    expect(t).toContain("[Add Old School RuneScape]");
    expect(t).not.toMatch(/this server\]/);
    expect(linkCard([], false).menu).toBeUndefined();
  });

  it("counts WoW characters instead of listing them, and removes them together", () => {
    const links = [
      account("Zezima", "osrs", "zezima", { totalLevel: 2277, combatLevel: 126 }),
      ...Array.from({ length: 30 }, (_, i) =>
        account(`char${i}`, "wow", `us:area-52:char${i}`, { level: i + 1, className: "Mage" }),
      ),
    ];
    const card = linkCard(links, false);
    const t = texts(card);
    expect(t).toContain("World of Warcraft Retail US · 30 characters · char29, 30 Mage");
    expect(t).not.toContain("char5 ");
    expect(t).toContain("**Hidden from this server**");
    expect(t).toContain("[Show in this server]");
    const menu = card.menu?.toJSON();
    expect(menu?.options.map((o) => o.value)).toEqual(["Zezima", "wow:retail:us"]);
  });

  it("says when this server sees them", () => {
    const t = texts(linkCard([account("a", "steam", "1")], true));
    expect(t).toContain("**Shown in this server**");
    expect(t).toContain("[Hide from this server]");
  });
});
