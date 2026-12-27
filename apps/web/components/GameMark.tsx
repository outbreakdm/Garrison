import { type LinkProvider, linkProviders } from "@garrison/brand";
import type { GroupableLink, LinkGroup } from "@garrison/db";
import type { ReactNode } from "react";

/** Short marks for each game, drawn on a chamfered plate: no third-party logos. */
const MARKS: Record<string, string> = {
  steam: "ST",
  battlenet: "BN",
  riotgames: "RG",
  leagueoflegends: "LoL",
  xbox: "XB",
  playstation: "PS",
  epicgames: "EG",
  bungie: "BG",
  roblox: "RB",
  osrs: "OS",
  rs3: "RS",
  twitch: "TW",
  wow: "WoW",
};

export const providerLabel = (provider: string) =>
  linkProviders[provider as LinkProvider]?.label ?? provider;

export function GameMark({ provider, small = false }: { provider: string; small?: boolean }) {
  return (
    <span className={`game-mark ${small ? "game-mark--sm" : ""}`} aria-hidden="true">
      {MARKS[provider] ?? provider.slice(0, 2).toUpperCase()}
    </span>
  );
}

/** A non-Retail WoW character says which version it's from. */
const WOW_VERSIONS: Record<string, string> = {
  classic: "Classic",
  era: "Classic Era",
  forever: "Forever",
};
const wowVersion = (flavor: unknown) =>
  typeof flavor === "string" ? (WOW_VERSIONS[flavor] ?? null) : null;

/** Game details a link carries: OSRS levels, or a WoW character's level, class and realm. */
export function linkDetail(d: Record<string, unknown>) {
  if (typeof d.totalLevel === "number")
    return typeof d.combatLevel === "number"
      ? `total ${d.totalLevel} · combat ${d.combatLevel}`
      : `total ${d.totalLevel}`;
  if (typeof d.level === "number")
    return typeof d.className === "string" || typeof d.realm === "string"
      ? [d.level, d.className, d.realm, wowVersion(d.flavor)].filter(Boolean).join(" · ")
      : [
          `level ${d.level}`,
          typeof d.games === "number" ? `${d.games.toLocaleString("en-US")} games` : null,
        ]
          .filter(Boolean)
          .join(" · ");
  if (typeof d.lolRank === "string") return `League ${d.lolRank}`;
  return "";
}

/** One linked account's row, or one row for all the WoW characters of a version and region. */
export function GameRow({
  group,
  small = false,
  children,
}: {
  group: LinkGroup<GroupableLink>;
  small?: boolean;
  /** Its actions. */
  children?: ReactNode;
}) {
  const [top] = group.links;
  const many = group.links.length > 1;
  const best = [top.displayName, top.details.level, top.details.className]
    .filter((v) => typeof v === "string" || typeof v === "number")
    .join(" ");
  return (
    <li className="game-row game-row--group">
      <GameMark provider={group.provider} small={small} />
      <span className="game-row__name">
        <strong>{many && group.wow ? `WoW ${group.wow.label}` : top.displayName}</strong>
        <span>
          {many
            ? `${group.links.length} characters · ${best}`
            : [providerLabel(group.provider), linkDetail(top.details)].filter(Boolean).join(" · ")}
        </span>
      </span>
      {top.verified ? null : (
        <span
          className="g-badge g-badge--caution"
          title="RuneScape can't prove whose account it is"
        >
          Claimed
        </span>
      )}
      {children ? <span className="game-row__actions">{children}</span> : null}
    </li>
  );
}
