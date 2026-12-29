import "server-only";
import { type ImportRow, parseMee6LeaderboardPage } from "@garrison/db";

const HOST = "https://mee6.xyz";
const PAGE = 1000;
const MAX_PAGES = 10;
const TIMEOUT_MS = 8_000;

export type Mee6Fetch =
  | { ok: true; rows: ImportRow[]; skipped: number }
  | { ok: false; error: string };

/**
 * MEE6's public leaderboard. Verified 2026-12-29: GET
 * https://mee6.xyz/api/plugins/levels/leaderboard/{guildId}?page=&limit=
 * returns players (id, username, level, xp, message_count) with no credentials
 * when the server has turned on "Make my server's leaderboard public".
 * A private or missing leaderboard answers 404 Guild not found (older reports
 * mentioned 401). Only this server's ID is requested; the host is fixed.
 */
export async function fetchMee6Leaderboard(guildId: string): Promise<Mee6Fetch> {
  if (!/^\d{17,20}$/.test(guildId)) return { ok: false, error: "That server ID isn't valid." };
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${HOST}/api/plugins/levels/leaderboard/${guildId}?page=${page}&limit=${PAGE}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { Accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
    } catch {
      return { ok: false, error: "Couldn't reach MEE6. Try again, or upload a CSV." };
    }
    if (res.status === 401 || res.status === 404) {
      return {
        ok: false,
        error:
          "MEE6 didn't share this server's leaderboard. In MEE6's dashboard, open Leaderboard and turn on Make my server's leaderboard public, or upload a CSV.",
      };
    }
    if (!res.ok)
      return { ok: false, error: "MEE6 didn't return a leaderboard. Try a CSV instead." };
    const raw: unknown = await res.json().catch(() => null);
    const parsed = parseMee6LeaderboardPage(raw);
    if (!parsed.ok) return parsed;
    rows.push(...parsed.rows);
    skipped += parsed.skipped;
    if (parsed.rows.length < PAGE) break;
    await new Promise((r) => setTimeout(r, 250));
  }
  if (!rows.length) return { ok: false, error: "MEE6's leaderboard for this server is empty." };
  return { ok: true, rows, skipped };
}
