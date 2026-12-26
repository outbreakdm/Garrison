import { ledgerTypeLabels } from "@garrison/brand";
import { isSnowflake } from "./security";

/** The log's kinds of event, as its filter pills and counts group them. */
export const LOG_KINDS = [
  { key: "members", label: "Members", starts: ["member_", "invite_", "bot_"] },
  { key: "messages", label: "Messages", starts: ["message_"] },
  { key: "voice", label: "Voice", starts: ["voice_"] },
  { key: "server", label: "Server", starts: ["channel_", "role_", "webhook_", "server_"] },
] as const;

export type LogKind = (typeof LOG_KINDS)[number]["key"];

export const kindOf = (type: string): LogKind | null =>
  LOG_KINDS.find((k) => k.starts.some((s) => type.startsWith(s)))?.key ?? null;

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** A day picked in the filter ("2026-12-01") as the moment it starts, in UTC like the page's times. */
export function dayStart(v: string | undefined, plusDays = 0): Date | undefined {
  if (!v || !DAY.test(v)) return undefined;
  const at = Date.parse(`${v}T00:00:00Z`);
  // "2026-02-31" parses to nothing or to March: only a real day counts.
  if (Number.isNaN(at) || new Date(at).toISOString().slice(0, 10) !== v) return undefined;
  return new Date(at + plusDays * 86_400_000);
}

type Raw = Record<string, string | undefined>;

/** The log page's filters as the address has them. Anything unknown is ignored. */
export function readLogFilter(q: Raw) {
  const kind = LOG_KINDS.find((k) => k.key === q.kind)?.key;
  const type = q.type && Object.hasOwn(ledgerTypeLabels, q.type) ? q.type : undefined;
  return {
    kind: type ? undefined : kind,
    type,
    channel: q.channel && isSnowflake(q.channel) ? q.channel : undefined,
    from: dayStart(q.from) ? q.from : undefined,
    to: dayStart(q.to) ? q.to : undefined,
    /** Only what the member did, not what was done to them. */
    did: q.did === "1" ? "1" : undefined,
  };
}
export type LogFilter = ReturnType<typeof readLogFilter>;

/** The same filters for the database, with the member once their name is looked up. */
export function logQuery(f: LogFilter, user: string | undefined) {
  const types = Object.keys(ledgerTypeLabels).filter((t) => kindOf(t) === f.kind);
  return {
    ...(user ? (f.did ? { actorId: user } : { userId: user }) : {}),
    type: f.type ?? (f.kind ? types : undefined),
    channelId: f.channel,
    from: dayStart(f.from),
    // The last day counts whole.
    to: dayStart(f.to, 1),
  };
}
