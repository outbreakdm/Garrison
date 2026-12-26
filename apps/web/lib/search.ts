import {
  type AccessArea,
  allows,
  cleanQuery,
  isAccessArea,
  type ResolvedAccess,
  searchCases,
  searchMembers,
} from "@garrison/db";
import { plainMentions } from "@/components/format";
import { getDb } from "./db";
import { SEARCH_ACTIONS, SEARCH_INDEX, type SearchEntry, searchIndex } from "./search-index";

export interface SearchHit {
  title: string;
  /** What kind of thing it is, or a line about it. */
  detail: string;
  href: string;
}
export interface SearchGroup {
  name: string;
  hits: SearchHit[];
}

/** The area a result's page belongs to: "/ranks?edit=settings" is "ranks". */
const areaOf = (path: string): AccessArea | null => {
  const area = path.split(/[/?#]/)[1] ?? "";
  return isAccessArea(area) ? area : null;
};

/**
 * Pages, actions, members and cases for the search page and the Ctrl K palette. Someone in an
 * access group finds only what their groups open: a result that leads to a 404 is no result,
 * and cases belong to those who can open Moderation. An action needs Edit where it happens.
 */
export async function searchServer({
  guildId,
  access,
  q: raw,
  limit,
}: {
  guildId: string;
  /** Null for managers, who can open everything. */
  access: ResolvedAccess | null;
  q: unknown;
  limit: number;
}): Promise<SearchGroup[]> {
  const q = cleanQuery(raw);
  const base = `/servers/${guildId}`;
  const can = (area: AccessArea, need: "view" | "edit" = "view") =>
    !access || allows(access, area, need);
  const open = (need: "view" | "edit") => (e: SearchEntry) => {
    const area = areaOf(e.path);
    if (area) return can(area, need);
    // The plan is no area: groups don't open it. The Overview and Help are everyone's.
    return !e.path.startsWith("/plan") || !access || !!access.level;
  };
  const hit = (e: SearchEntry): SearchHit => ({
    title: e.title,
    detail: e.where,
    href: `${base}${e.path}`,
  });
  if (!q)
    return groups([
      ["Do something", SEARCH_ACTIONS.filter(open("edit")).slice(0, 6).map(hit)],
      [
        "Go to",
        SEARCH_INDEX.filter((e) => e.where === "Page")
          .filter(open("view"))
          .map(hit),
      ],
    ]);
  const db = await getDb();
  const [members, cases] = await Promise.all([
    can("ledger") ? searchMembers(db, guildId, q, limit) : [],
    can("watch") ? searchCases(db, guildId, q, limit) : [],
  ]);
  return groups([
    ["Do something", searchIndex(q, SEARCH_ACTIONS).filter(open("edit")).slice(0, limit).map(hit)],
    [
      "Settings and pages",
      searchIndex(q)
        .filter(open("view"))
        .slice(0, limit * 2)
        .map(hit),
    ],
    [
      "Members",
      members.map((m) => ({
        title: m.name ?? m.userId,
        detail: m.level === null ? "Has cases" : `Level ${m.level}`,
        href: `${base}/ledger?user=${m.userId}`,
      })),
    ],
    [
      "Cases",
      cases.map((c) => ({
        title: `#${c.caseNumber} ${c.action}${c.targetTag ? `, ${c.targetTag}` : ""}`,
        detail: c.reason ? plainMentions(c.reason) : "No reason given",
        href: `${base}/watch?q=%23${c.caseNumber}`,
      })),
    ],
  ]);
}

const groups = (all: [string, SearchHit[]][]): SearchGroup[] =>
  all.filter(([, hits]) => hits.length).map(([name, hits]) => ({ name, hits }));
