/**
 * Member reports: a member flags a message or a person, staff get a card, and the dashboard
 * lists what happened. Pure and shared: the bot checks a filing, the dashboard shows statuses.
 */

export const REPORT_STATUSES = [
  "open",
  "dismissed",
  "warned",
  "timed_out",
  "message_deleted",
] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  open: "Open",
  dismissed: "Dismissed",
  warned: "Warned",
  timed_out: "Timed out",
  message_deleted: "Message deleted",
};

export const REPORT_LIMITS = {
  reason: 500,
  snippet: 500,
  /** One filing a minute, and this many in an hour, per member. */
  perHour: 5,
  gapMs: 60_000,
  hourMs: 3_600_000,
  /** The same message, or the same person with no message, stays a duplicate this long. */
  dedupeMs: 24 * 3_600_000,
} as const;

export const DEFAULT_REPORT_SETTINGS = {
  enabled: true,
  channelId: null as string | null,
  staffRoleId: null as string | null,
};

const SNOWFLAKE = /^\d{17,20}$/;

export function checkReportSettings(raw: {
  enabled?: unknown;
  channelId?: unknown;
  staffRoleId?: unknown;
}):
  | { ok: true; value: { enabled: boolean; channelId: string | null; staffRoleId: string | null } }
  | { ok: false; error: string } {
  const channel =
    raw.channelId === null || raw.channelId === undefined || raw.channelId === ""
      ? null
      : String(raw.channelId);
  const role =
    raw.staffRoleId === null || raw.staffRoleId === undefined || raw.staffRoleId === ""
      ? null
      : String(raw.staffRoleId);
  if (channel && !SNOWFLAKE.test(channel))
    return { ok: false, error: "Pick the channel reports go to from this server's list." };
  if (role && !SNOWFLAKE.test(role))
    return { ok: false, error: "Pick the staff role from this server's list." };
  return {
    ok: true,
    value: {
      enabled: raw.enabled !== false && raw.enabled !== "off",
      channelId: channel,
      staffRoleId: role,
    },
  };
}

/** Why this filing can't go through, or null. */
export function reportReasonProblem(reason: string) {
  const text = reason.trim().replace(/\r\n/g, "\n");
  if (!text) return "Write why you're reporting this.";
  if (text.length > REPORT_LIMITS.reason)
    return `A reason holds ${REPORT_LIMITS.reason} characters.`;
  return null;
}
