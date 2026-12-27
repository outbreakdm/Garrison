import { type LinkProvider, linkProviders } from "@garrison/brand";
import type { GroupableLink, LinkedAccount, LinkGroup } from "@garrison/db";
import { safeText } from "../../lib/text.js";

export const providerLabel = (p: string) => linkProviders[p as LinkProvider]?.label ?? p;

type LinkFacts = Pick<LinkedAccount, "provider" | "displayName" | "verified" | "details">;

/** One account in plain words, for drawn images: "OSRS · Zezima · total 2277 · combat 126". */
export function plainLink(l: LinkFacts, opts: { proof?: boolean } = {}) {
  const parts = [providerLabel(l.provider), l.displayName];
  const d = l.details as Record<string, unknown>;
  if (l.provider === "osrs" && typeof d.totalLevel === "number")
    parts.push(`total ${d.totalLevel}`, `combat ${d.combatLevel}`);
  if (l.provider === "rs3" && typeof d.totalLevel === "number") parts.push(`total ${d.totalLevel}`);
  if (l.provider === "wow" && typeof d.level === "number") {
    parts.push(`${d.level} ${typeof d.className === "string" ? d.className : ""}`.trim());
    if (typeof d.realm === "string") parts.push(d.realm);
    if (d.flavor === "classic") parts.push("Classic");
    if (d.flavor === "era") parts.push("Classic Era");
    if (d.flavor === "forever") parts.push("Forever");
  }
  if (l.provider === "steam" && typeof d.level === "number") {
    parts.push(`level ${d.level}`);
    if (typeof d.games === "number") parts.push(`${d.games.toLocaleString("en-US")} games`);
  }
  if (l.provider === "riotgames" && typeof d.lolRank === "string")
    parts.push(`League ${d.lolRank}`);
  if (opts.proof !== false) parts.push(l.verified ? "verified" : "claimed");
  return parts.join(" · ");
}

/** One account, as a roster line: "OSRS · Zezima · total 2277 · combat 126 · claimed". */
export const describeLink = (l: LinkFacts) => safeText(plainLink(l));

/** "World of Warcraft Retail US" for characters together, else the game's name. */
export const groupName = (g: Pick<LinkGroup<GroupableLink>, "provider" | "wow">) =>
  g.wow ? `${providerLabel(g.provider)} ${g.wow.label}` : providerLabel(g.provider);

/** A group as one line: characters from one Battle.net sign-in are counted, not listed. */
export function describeGroup(g: LinkGroup<GroupableLink>) {
  const [top, ...rest] = g.links;
  if (!rest.length) return describeLink(top);
  const { level, className } = top.details;
  const facts = [level, className].filter((v) => typeof v === "number" || typeof v === "string");
  return safeText(
    `${groupName(g)} · ${g.links.length} characters · ${top.displayName}${facts.length ? `, ${facts.join(" ")}` : ""}`,
  );
}
