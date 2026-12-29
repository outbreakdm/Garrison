/**
 * Bring levels over from another bot. Pure: parse a file or a MEE6 leaderboard
 * page, then map each member onto Garrison's XP curve. Shared by the dashboard
 * (preview) and the bot (apply).
 */

import { xpForNextLevel } from "./rank-boosts";
import { levelForXp } from "./repo/ranks";

export const IMPORT_MAX_ROWS = 10_000;
export const IMPORT_MAX_BYTES = 2_000_000;
export const IMPORT_LEVEL_MAX = 500;
export const IMPORT_XP_MAX = 50_000_000;

export const IMPORT_SOURCES = ["csv", "mee6", "lurkr"] as const;
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export const isImportSource = (v: unknown): v is ImportSource =>
  typeof v === "string" && (IMPORT_SOURCES as readonly string[]).includes(v);

export const IMPORT_MODES = ["keep_levels", "keep_xp"] as const;
export type ImportMode = (typeof IMPORT_MODES)[number];
export const isImportMode = (v: unknown): v is ImportMode =>
  typeof v === "string" && (IMPORT_MODES as readonly string[]).includes(v);

const SNOWFLAKE = /^\d{17,20}$/;

/** Total XP needed to stand at the start of `level` (level 0 is 0 XP). */
export function xpToReachLevel(level: number) {
  const n = Math.max(0, Math.min(IMPORT_LEVEL_MAX, Math.floor(level)));
  let xp = 0;
  for (let l = 0; l < n; l++) xp += xpForNextLevel(l);
  return xp;
}

export interface ImportRow {
  userId: string;
  username: string;
  /** Level on the source bot, if the file or API gave one. */
  sourceLevel: number | null;
  /** XP on the source bot, if the file or API gave one. */
  sourceXp: number | null;
  messages: number | null;
}

export interface MappedRow extends ImportRow {
  xp: number;
  level: number;
}

export type ParseResult =
  | { ok: true; rows: ImportRow[]; skipped: number }
  | { ok: false; error: string };

const asInt = (v: unknown): number | null => {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "string" && /^-?\d+(\.\d+)?$/.test(v.trim())) return Math.trunc(Number(v));
  return null;
};

const asId = (v: unknown): string | null => {
  if (typeof v === "number" && Number.isFinite(v)) {
    const s = String(Math.trunc(v));
    return SNOWFLAKE.test(s) ? s : null;
  }
  if (typeof v === "string" && SNOWFLAKE.test(v.trim())) return v.trim();
  return null;
};

const asName = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 80) : "");

function takeRow(raw: {
  userId: unknown;
  username?: unknown;
  level?: unknown;
  xp?: unknown;
  messages?: unknown;
}): ImportRow | null {
  const userId = asId(raw.userId);
  if (!userId) return null;
  const sourceLevel = asInt(raw.level);
  const sourceXp = asInt(raw.xp);
  const messages = asInt(raw.messages);
  if (sourceLevel === null && sourceXp === null) return null;
  if (sourceLevel !== null && (sourceLevel < 0 || sourceLevel > IMPORT_LEVEL_MAX)) return null;
  if (sourceXp !== null && (sourceXp < 0 || sourceXp > IMPORT_XP_MAX)) return null;
  return {
    userId,
    username: asName(raw.username),
    sourceLevel,
    sourceXp,
    messages: messages !== null && messages >= 0 ? messages : null,
  };
}

function dedupe(rows: ImportRow[]) {
  const seen = new Map<string, ImportRow>();
  for (const row of rows) seen.set(row.userId, row);
  return [...seen.values()];
}

/** Split a CSV line, keeping commas inside quotes. */
export function splitCsvLine(line: string): string[] {
  const out: string[] = [];
  let cur = "";
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i] as string;
    if (quoted) {
      if (c === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else quoted = false;
      } else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") {
      out.push(cur);
      cur = "";
    } else cur += c;
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

const HEADER_ALIASES: Record<string, "userId" | "username" | "level" | "xp" | "messages"> = {
  user_id: "userId",
  userid: "userId",
  id: "userId",
  discord_id: "userId",
  discordid: "userId",
  member_id: "userId",
  username: "username",
  name: "username",
  user: "username",
  tag: "username",
  level: "level",
  lvl: "level",
  xp: "xp",
  exp: "xp",
  experience: "xp",
  messages: "messages",
  message_count: "messages",
  messagecount: "messages",
};

/**
 * CSV with a header row. Required: a user ID column, and a level or XP column.
 * Extra columns are ignored. Documented on the Leveling import tab.
 */
export function parseImportCsv(text: string): ParseResult {
  const cleaned = text
    .replace(/^\uFEFF/, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n");
  const lines = cleaned.split("\n").filter((l) => l.trim());
  if (lines.length < 2)
    return { ok: false, error: "That CSV needs a header row and at least one member." };
  const header = splitCsvLine(lines[0] as string).map((h) =>
    h.toLowerCase().replace(/[\s-]+/g, "_"),
  );
  const cols = header.map((h) => HEADER_ALIASES[h] ?? null);
  if (!cols.includes("userId"))
    return { ok: false, error: "The header needs a user_id column (the member's Discord ID)." };
  if (!cols.includes("level") && !cols.includes("xp"))
    return { ok: false, error: "The header needs a level column, an xp column, or both." };
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    if (rows.length >= IMPORT_MAX_ROWS) break;
    const cells = splitCsvLine(line);
    const raw: Record<string, string> = {};
    cols.forEach((key, i) => {
      if (key) raw[key] = cells[i] ?? "";
    });
    const row = takeRow({
      userId: raw.userId,
      username: raw.username,
      level: raw.level,
      xp: raw.xp,
      messages: raw.messages,
    });
    if (row) rows.push(row);
    else skipped++;
  }
  if (!rows.length)
    return {
      ok: false,
      error: "No usable rows. Each row needs a Discord user ID and a level or XP.",
    };
  return { ok: true, rows: dedupe(rows), skipped };
}

/**
 * Lurkr's documented leveling export (Danger Zone → Download Leveling Data):
 * `{ levels: [{ userId, xp, level, messageCount, user: { username } }] }`.
 */
export function parseLurkrExport(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object")
    return { ok: false, error: "That file isn't a Lurkr leveling export." };
  const levels = (raw as { levels?: unknown }).levels;
  if (!Array.isArray(levels))
    return { ok: false, error: "A Lurkr export is a JSON object with a levels list." };
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const item of levels) {
    if (rows.length >= IMPORT_MAX_ROWS) break;
    if (!item || typeof item !== "object") {
      skipped++;
      continue;
    }
    const r = item as Record<string, unknown>;
    const user = r.user && typeof r.user === "object" ? (r.user as Record<string, unknown>) : {};
    const row = takeRow({
      userId: r.userId,
      username: user.username ?? r.username,
      level: r.level,
      xp: r.xp,
      messages: r.messageCount ?? r.messages,
    });
    if (row) rows.push(row);
    else skipped++;
  }
  if (!rows.length)
    return {
      ok: false,
      error: "That Lurkr export had no members with a user ID and a level or XP.",
    };
  return { ok: true, rows: dedupe(rows), skipped };
}

/** One page of MEE6's public leaderboard JSON (`players` with id, username, level, xp). */
export function parseMee6LeaderboardPage(raw: unknown): ParseResult {
  if (!raw || typeof raw !== "object")
    return { ok: false, error: "MEE6 didn't return a leaderboard." };
  const players = (raw as { players?: unknown }).players;
  if (!Array.isArray(players)) return { ok: false, error: "MEE6 didn't return a leaderboard." };
  const rows: ImportRow[] = [];
  let skipped = 0;
  for (const item of players) {
    if (!item || typeof item !== "object") {
      skipped++;
      continue;
    }
    const r = item as Record<string, unknown>;
    const row = takeRow({
      userId: r.id,
      username: r.username,
      level: r.level,
      xp: r.xp,
      messages: r.message_count,
    });
    if (row) rows.push(row);
    else skipped++;
  }
  return { ok: true, rows, skipped };
}

export function parseImportJson(raw: unknown): ParseResult {
  if (raw && typeof raw === "object" && Array.isArray((raw as { levels?: unknown }).levels))
    return parseLurkrExport(raw);
  if (raw && typeof raw === "object" && Array.isArray((raw as { players?: unknown }).players))
    return parseMee6LeaderboardPage(raw);
  return { ok: false, error: "Upload a CSV, a Lurkr leveling export, or a MEE6 leaderboard JSON." };
}

/**
 * Map one source row onto Garrison's curve.
 * - keep_levels: the least XP that reaches the same level. MEE6 uses the same
 *   curve as Garrison, so its XP is kept and progress inside the level stays.
 * - keep_xp: the source XP is stored as-is; the level follows Garrison's curve.
 * A row with only XP is treated as keep_xp. A row with only a level uses keep_levels.
 */
export function mapImportedRow(
  row: ImportRow,
  source: ImportSource,
  mode: ImportMode,
): MappedRow | null {
  if (mode === "keep_levels" && row.sourceLevel !== null) {
    if (source === "mee6" && row.sourceXp !== null) {
      const xp = row.sourceXp;
      return { ...row, xp, level: levelForXp(xp).level };
    }
    const xp = xpToReachLevel(row.sourceLevel);
    return { ...row, xp, level: row.sourceLevel };
  }
  if (row.sourceXp !== null) {
    const xp = row.sourceXp;
    return { ...row, xp, level: levelForXp(xp).level };
  }
  if (row.sourceLevel !== null) {
    const xp = xpToReachLevel(row.sourceLevel);
    return { ...row, xp, level: row.sourceLevel };
  }
  return null;
}

export function mapImportedRows(
  rows: ImportRow[],
  source: ImportSource,
  mode: ImportMode,
): MappedRow[] {
  return rows.flatMap((row) => {
    const mapped = mapImportedRow(row, source, mode);
    return mapped ? [mapped] : [];
  });
}

export function defaultImportMode(source: ImportSource): ImportMode {
  return source === "mee6" ? "keep_xp" : "keep_levels";
}
