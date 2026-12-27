/**
 * Linked game accounts as people think of them: one entry per account, except World of Warcraft,
 * where one Battle.net sign-in brings up to 50 characters. Those stay together by version and
 * region, so a list shows "WoW Retail US, 12 characters", not twelve rows.
 */

export const WOW_VERSION_LABELS: Record<string, string> = {
  retail: "Retail",
  classic: "Classic",
  era: "Classic Era",
  forever: "Forever",
};

export interface GroupableLink {
  id: string;
  provider: string;
  accountId: string;
  displayName: string;
  verified: boolean;
  details: Record<string, unknown>;
}

export interface LinkGroup<T extends GroupableLink> {
  /** "wow:retail:us", or the link's own id. */
  key: string;
  provider: string;
  /** Set for WoW characters: which version and region they came from. */
  wow: ReturnType<typeof wowSource> | null;
  /** Highest level first. */
  links: [T, ...T[]];
}

/** Which WoW version and region a character's account ID names: "us:…" or "classic:us:…". */
export function wowSource(accountId: string) {
  const [first = "", second = ""] = accountId.split(":");
  const flavor = Object.hasOwn(WOW_VERSION_LABELS, first) ? first : "retail";
  const region = flavor === first ? second : first;
  return {
    flavor,
    region,
    label: `${WOW_VERSION_LABELS[flavor]} ${region.toUpperCase()}`.trim(),
    /** The start of every account ID from the same version and region. */
    prefix: flavor === "retail" ? `${region}:` : `${flavor}:${region}:`,
  };
}

const level = (l: GroupableLink) => (typeof l.details.level === "number" ? l.details.level : 0);

export function groupLinks<T extends GroupableLink>(links: T[]): LinkGroup<T>[] {
  const groups = new Map<string, LinkGroup<T>>();
  for (const link of links) {
    const wow = link.provider === "wow" ? wowSource(link.accountId) : null;
    const key = wow ? `wow:${wow.flavor}:${wow.region}` : link.id;
    const group = groups.get(key);
    if (group) group.links.push(link);
    else groups.set(key, { key, provider: link.provider, wow, links: [link] });
  }
  for (const g of groups.values()) g.links.sort((a, b) => level(b) - level(a));
  return [...groups.values()];
}
