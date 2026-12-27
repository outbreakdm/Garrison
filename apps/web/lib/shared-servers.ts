import "server-only";
import {
  type AccessLevel,
  listActiveGuilds,
  listGuildIdsGrantedTo,
  listGuildIdsWithRoleGrants,
} from "@garrison/db";
import { getDb } from "./db";
import { memberNow } from "./discord";
import { guildAccessFor } from "./session";

/** Who someone is in a server right now, as Discord says (30 s cache). */
export type Standing = "owner" | "admin" | "shared" | "member" | "gone" | "unknown";

/**
 * Where this person stands in each of these servers, asked of Discord live: the list from
 * sign-in can be a week old, so nothing about a server (its plan, its numbers) shows on the
 * strength of it. "gone": not in it any more. "unknown": Discord didn't answer.
 */
export async function standingsIn(guildIds: string[], userId: string) {
  const found = await Promise.all(
    guildIds.map(async (id): Promise<Standing> => {
      try {
        const member = await memberNow(id, userId);
        if (!member) return "gone";
        if (member.manage) return member.owner ? "owner" : "admin";
        return (await guildAccessFor(id, userId)) ? "shared" : "member";
      } catch {
        return "unknown";
      }
    }),
  );
  return new Map(guildIds.map((id, i) => [id, found[i] as Standing]));
}

type Session = { userId: string; manageableGuildIds: string[]; memberGuildIds: string[] };

/**
 * Servers someone shared with this user (by name or by one of their roles), for the server
 * list and switcher. Each is confirmed live, membership included, the same way every page
 * checks access: a grant that no longer applies simply doesn't show. `own`: servers already
 * listed as theirs to run (by default, the ones from sign-in).
 */
export async function listSharedGuilds(
  session: Session,
  own: Iterable<string> = session.manageableGuildIds,
) {
  const db = await getDb();
  const manageable = new Set(own);
  const [direct, byRole] = await Promise.all([
    listGuildIdsGrantedTo(db, session.userId),
    listGuildIdsWithRoleGrants(db, session.memberGuildIds),
  ]);
  const candidates = [...new Set([...direct, ...byRole])]
    .filter((id) => !manageable.has(id))
    .slice(0, 25);
  if (!candidates.length) return [];
  const guilds = await listActiveGuilds(db, candidates);
  // One server Discord can't answer for right now is left out, not the whole list.
  const found = await Promise.all(
    guilds.map((g) => guildAccessFor(g.id, session.userId).catch(() => null)),
  );
  return guilds.flatMap((g, i) => {
    const a = found[i];
    if (!a || a.manager) return [];
    // Access only through groups lists the groups; a Viewer or Editor grant, its level.
    return [
      {
        ...g,
        level: (a.access.level ?? "viewer") as AccessLevel,
        groups: a.access.level ? [] : a.access.groups,
      },
    ];
  });
}
