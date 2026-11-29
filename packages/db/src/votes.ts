/**
 * Votes for Garrison on bot lists. Top.gg and discordbotlist.com tell the dashboard about each
 * vote through a webhook; the bot pays the server's vote reward (Economy, "Coins for a vote")
 * and, only for members who asked, sends a DM when they can vote again. Votes are a bonus,
 * never a gate: nothing in Garrison needs one (Top.gg's voting guidelines). Pure and shared.
 */

export type VoteSite = "topgg" | "dbl";

export const VOTE_SITES: Record<VoteSite, { name: string; short: string }> = {
  topgg: { name: "Top.gg", short: "Top.gg" },
  dbl: { name: "discordbotlist.com", short: "DBL" },
};

/** Both lists let someone vote once every 12 hours. */
export const VOTE_COOLDOWN_MS = 12 * 3_600_000;
/** A vote the bot hasn't handled after this long is closed with nothing paid. */
export const VOTE_REWARD_WINDOW_MS = 24 * 3_600_000;
/** How long after opening /vote a vote from a site that can't name the server counts there. */
export const VOTE_INTENT_MS = 2 * 3_600_000;
/**
 * AI assistant supplies a vote gives the server it counts in, used after the monthly pool like
 * a pack. The database holds the same numbers (grant_vote_supplies, migration 0105) and is
 * what enforces them.
 */
export const VOTE_SUPPLIES = 10;
export const VOTE_SUPPLIES_PER_MONTH = 100;
export const VOTE_SUPPLIES_DAYS = 30;

/** A reminder isn't sent once the voter could have voted again this long ago. */
export const VOTE_REMIND_WINDOW_MS = 6 * 3_600_000;

export interface IncomingVote {
  site: VoteSite;
  /** The site's own ID for this vote: a webhook sent twice counts once. */
  voteKey: string;
  userId: string;
  guildId: string | null;
  weight: 1 | 2;
  votedAt: Date;
  expiresAt: Date;
}

const SNOWFLAKE = /^\d{17,20}$/;
const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});
const str = (v: unknown) => (typeof v === "string" ? v : typeof v === "number" ? String(v) : "");

/** A server ID from the vote link's query (`?guild=<id>`), as an object or a query string. */
function guildFromQuery(query: unknown): string | null {
  let raw = "";
  if (typeof query === "string")
    raw = new URLSearchParams(query.replace(/^\?/, "")).get("guild") ?? "";
  else raw = str(obj(query).guild);
  return SNOWFLAKE.test(raw) ? raw : null;
}

function date(v: unknown, fallback: Date): Date {
  const d = typeof v === "string" || typeof v === "number" ? new Date(v) : null;
  return d && !Number.isNaN(d.getTime()) ? d : fallback;
}

/**
 * A Top.gg webhook body. v1 (`{ type: "vote.create", data: {...} }`, signed) and the older v0
 * (`{ bot, user, type: "upvote", isWeekend, query }`, a shared secret) are both read, so the
 * webhook keeps working whichever the listing is set to. Tests and anything else are null.
 */
export function parseTopggVote(body: unknown, now = new Date()): IncomingVote | null {
  const b = obj(body);
  if (b.type === "vote.create") {
    const d = obj(b.data);
    const user = obj(d.user);
    const userId = str(user.platform_id ?? user.id);
    const id = str(d.id);
    if (!SNOWFLAKE.test(userId) || !id || id.length > 100) return null;
    const votedAt = date(d.created_at, now);
    return {
      site: "topgg",
      voteKey: id,
      userId,
      guildId: guildFromQuery(d.query),
      weight: Number(d.weight) >= 2 ? 2 : 1,
      votedAt,
      expiresAt: date(d.expires_at, new Date(votedAt.getTime() + VOTE_COOLDOWN_MS)),
    };
  }
  if (b.type === "upvote") {
    const userId = str(b.user);
    if (!SNOWFLAKE.test(userId)) return null;
    return {
      site: "topgg",
      // v0 has no vote ID: one vote per member per 12-hour window.
      voteKey: `${userId}:${Math.floor(now.getTime() / VOTE_COOLDOWN_MS)}`,
      userId,
      guildId: guildFromQuery(b.query),
      weight: b.isWeekend === true ? 2 : 1,
      votedAt: now,
      expiresAt: new Date(now.getTime() + VOTE_COOLDOWN_MS),
    };
  }
  return null;
}

/**
 * A discordbotlist.com webhook body (`{ id, username, avatar, admin }`). It names the voter
 * only, so the vote counts in the server where they last opened /vote. It has no vote ID: one
 * vote per member per hour is kept, enough to drop a webhook sent twice.
 */
export function parseDblVote(body: unknown, now = new Date()): IncomingVote | null {
  const userId = str(obj(body).id);
  if (!SNOWFLAKE.test(userId)) return null;
  return {
    site: "dbl",
    voteKey: `${userId}:${Math.floor(now.getTime() / 3_600_000)}`,
    userId,
    guildId: null,
    weight: 1,
    votedAt: now,
    expiresAt: new Date(now.getTime() + VOTE_COOLDOWN_MS),
  };
}

/** Where a vote counts: the server its link named, else where they opened /vote just before. */
export function voteGuild(
  vote: { guildId: string | null; votedAt: Date },
  voter: { guildId: string | null; guildAt: Date | null } | null,
): string | null {
  if (vote.guildId) return vote.guildId;
  if (!voter?.guildId || !voter.guildAt) return null;
  const gap = vote.votedAt.getTime() - voter.guildAt.getTime();
  return gap >= -60_000 && gap <= VOTE_INTENT_MS ? voter.guildId : null;
}

/** The vote page on each list, set up from the bot's keys (a site with no key isn't shown). */
export function voteLinks(opts: {
  appId: string;
  guildId?: string | null;
  topgg?: boolean;
  dbl?: boolean;
  /** discordbotlist.com's address for the bot, when it isn't the application ID. */
  dblSlug?: string | null;
}): { site: VoteSite; url: string }[] {
  const out: { site: VoteSite; url: string }[] = [];
  if (opts.topgg) {
    const q = opts.guildId && SNOWFLAKE.test(opts.guildId) ? `?guild=${opts.guildId}` : "";
    out.push({ site: "topgg", url: `https://top.gg/bot/${opts.appId}/vote${q}` });
  }
  if (opts.dbl)
    out.push({
      site: "dbl",
      url: `https://discordbotlist.com/bots/${encodeURIComponent(opts.dblSlug || opts.appId)}/upvote`,
    });
  return out;
}
