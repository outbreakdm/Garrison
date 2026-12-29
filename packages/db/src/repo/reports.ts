import { and, count, desc, eq, gte, sql } from "drizzle-orm";
import type { Db } from "../client";
import { DEFAULT_REPORT_SETTINGS, REPORT_LIMITS, type ReportStatus } from "../reports";
import { type MemberReport, memberReports, type ReportSettings, reportSettings } from "../schema";

export type { MemberReport, ReportSettings };

export async function getReportSettings(db: Db, guildId: string): Promise<ReportSettings> {
  const [row] = await db.select().from(reportSettings).where(eq(reportSettings.guildId, guildId));
  return (
    row ?? {
      guildId,
      ...DEFAULT_REPORT_SETTINGS,
      updatedAt: new Date(0),
    }
  );
}

export async function listReports(
  db: Db,
  guildId: string,
  status: ReportStatus | null,
  limit = 50,
) {
  return db
    .select()
    .from(memberReports)
    .where(
      status
        ? and(eq(memberReports.guildId, guildId), eq(memberReports.status, status))
        : eq(memberReports.guildId, guildId),
    )
    .orderBy(desc(memberReports.createdAt))
    .limit(limit);
}

export async function countOpenReports(db: Db, guildId: string) {
  const [row] = await db
    .select({ n: count() })
    .from(memberReports)
    .where(and(eq(memberReports.guildId, guildId), eq(memberReports.status, "open")));
  return row?.n ?? 0;
}

export async function getReport(db: Db, guildId: string, id: string) {
  const [row] = await db
    .select()
    .from(memberReports)
    .where(and(eq(memberReports.guildId, guildId), eq(memberReports.id, id)));
  return row ?? null;
}

export async function setReportStaffMessage(
  db: Db,
  id: string,
  staff: { channelId: string; messageId: string },
) {
  await db
    .update(memberReports)
    .set({ staffChannelId: staff.channelId, staffMessageId: staff.messageId })
    .where(eq(memberReports.id, id));
}

/**
 * Close an open report. Returns the row, or null when it was already handled.
 */
export async function closeReport(
  db: Db,
  guildId: string,
  id: string,
  close: { status: Exclude<ReportStatus, "open">; handledBy: string; caseNumber?: number | null },
) {
  const [row] = await db
    .update(memberReports)
    .set({
      status: close.status,
      handledBy: close.handledBy,
      handledAt: new Date(),
      caseNumber: close.caseNumber ?? null,
    })
    .where(
      and(
        eq(memberReports.guildId, guildId),
        eq(memberReports.id, id),
        eq(memberReports.status, "open"),
      ),
    )
    .returning();
  return row ?? null;
}

export type FileReportResult =
  | { ok: true; report: MemberReport }
  | { ok: false; error: string; wait?: number };

/**
 * Store a report when the reporter is under the rate limit and this isn't a duplicate.
 * Rate limits and duplicates are counted from stored rows, so they survive a restart.
 */
export async function fileReport(
  db: Db,
  input: {
    guildId: string;
    reporterId: string;
    reporterTag: string;
    targetId: string;
    targetTag: string;
    channelId: string | null;
    messageId: string | null;
    snippet: string | null;
    reason: string;
  },
  now = new Date(),
): Promise<FileReportResult> {
  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(hashtext(${`garrison:report:${input.guildId}:${input.reporterId}`}))`,
    );
    const hourAgo = new Date(now.getTime() - REPORT_LIMITS.hourMs);
    const recent = await tx
      .select({ createdAt: memberReports.createdAt })
      .from(memberReports)
      .where(
        and(
          eq(memberReports.guildId, input.guildId),
          eq(memberReports.reporterId, input.reporterId),
          gte(memberReports.createdAt, hourAgo),
        ),
      )
      .orderBy(desc(memberReports.createdAt));
    const last = recent[0]?.createdAt;
    if (last && now.getTime() - last.getTime() < REPORT_LIMITS.gapMs) {
      const wait = Math.ceil((REPORT_LIMITS.gapMs - (now.getTime() - last.getTime())) / 1000);
      return { ok: false, error: `One report a minute. Try again in ${wait}s.`, wait };
    }
    if (recent.length >= REPORT_LIMITS.perHour)
      return {
        ok: false,
        error: `That's ${REPORT_LIMITS.perHour} reports this hour. Try again later.`,
      };

    const since = new Date(now.getTime() - REPORT_LIMITS.dedupeMs);
    const dup = await tx
      .select({ id: memberReports.id })
      .from(memberReports)
      .where(
        and(
          eq(memberReports.guildId, input.guildId),
          eq(memberReports.reporterId, input.reporterId),
          gte(memberReports.createdAt, since),
          input.messageId
            ? eq(memberReports.messageId, input.messageId)
            : and(
                eq(memberReports.targetId, input.targetId),
                sql`${memberReports.messageId} IS NULL`,
              ),
        ),
      )
      .limit(1);
    if (dup.length)
      return {
        ok: false,
        error: input.messageId
          ? "You already reported this message."
          : "You already reported this member.",
      };

    const [report] = await tx
      .insert(memberReports)
      .values({
        guildId: input.guildId,
        reporterId: input.reporterId,
        reporterTag: input.reporterTag,
        targetId: input.targetId,
        targetTag: input.targetTag,
        channelId: input.channelId,
        messageId: input.messageId,
        snippet: input.snippet,
        reason: input.reason,
      })
      .returning();
    if (!report) return { ok: false, error: "The report couldn't be saved. Try again." };
    return { ok: true, report };
  });
}
