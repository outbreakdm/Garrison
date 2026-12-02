import { and, desc, eq, ilike, inArray, or, sql } from "drizzle-orm";
import type { Db } from "../client";
import { dashboardActions, guilds, type StaffAuditRow, staffAudit } from "../schema";

/** Staff support tools (docs/ROADMAP.md S2 onward). Read and written by the dashboard. */

export type StaffTargetKind = "guild" | "user" | "error" | "page";

export interface StaffAuditInput {
  staffId: string;
  staffName: string;
  action: string;
  targetKind: StaffTargetKind;
  targetId?: string | null;
  detail?: string | null;
}

/** Note what a staff member looked at or did. Never throws: the page still works without it. */
export async function recordStaffAudit(db: Db, row: StaffAuditInput): Promise<void> {
  await db
    .insert(staffAudit)
    .values({
      staffId: row.staffId,
      staffName: row.staffName.slice(0, 100),
      action: row.action.slice(0, 40),
      targetKind: row.targetKind,
      targetId: row.targetId?.slice(0, 64) ?? null,
      detail: row.detail?.slice(0, 1000) ?? null,
    })
    .catch(() => {});
}

/** The audit, newest first: everything, or about one server, user or error. */
export function listStaffAudit(
  db: Db,
  filter: { targetKind?: StaffTargetKind; targetId?: string; writesOnly?: boolean } = {},
  limit = 100,
): Promise<StaffAuditRow[]> {
  return db
    .select()
    .from(staffAudit)
    .where(
      and(
        filter.targetKind ? eq(staffAudit.targetKind, filter.targetKind) : undefined,
        filter.targetId ? eq(staffAudit.targetId, filter.targetId) : undefined,
        filter.writesOnly ? sql`${staffAudit.action} <> 'view'` : undefined,
      ),
    )
    .orderBy(desc(staffAudit.createdAt))
    .limit(limit);
}

export interface StaffServerRow {
  id: string;
  name: string;
  joinedAt: Date;
  leftAt: Date | null;
}

/** Servers Garrison knows by exact ID or by name (part of it, any case), present ones first. */
export async function findServers(db: Db, query: string, limit = 25): Promise<StaffServerRow[]> {
  const q = query.trim().slice(0, 100);
  if (!q) return [];
  const pattern = `%${q.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  return db
    .select({ id: guilds.id, name: guilds.name, joinedAt: guilds.joinedAt, leftAt: guilds.leftAt })
    .from(guilds)
    .where(or(eq(guilds.id, q), ilike(guilds.name, pattern)))
    .orderBy(sql`${guilds.leftAt} IS NOT NULL`, guilds.name)
    .limit(limit);
}

/** One server Garrison knows (or knew: `leftAt` set), or null. */
export async function getStaffServer(db: Db, guildId: string): Promise<StaffServerRow | null> {
  const [row] = await db
    .select({ id: guilds.id, name: guilds.name, joinedAt: guilds.joinedAt, leftAt: guilds.leftAt })
    .from(guilds)
    .where(eq(guilds.id, guildId));
  return row ?? null;
}

/** Staff stop a request stuck waiting or running. False when it already finished. */
export async function staffCancelAction(db: Db, actorId: string, actionId: string) {
  const rows = (await db.execute(
    sql`select staff_cancel_action(${actorId}, ${actionId}::uuid) as cancelled`,
  )) as unknown as { cancelled: boolean }[] | { rows: { cancelled: boolean }[] };
  const row = Array.isArray(rows) ? rows[0] : rows.rows[0];
  return Boolean(row?.cancelled);
}

/**
 * Staff send a failed request again, as it was: the same kind, payload and requester (the bot
 * checks that person's access again, as for any request). Null if it isn't a failed request.
 */
export async function staffRetryAction(db: Db, guildId: string, actionId: string) {
  const [old] = await db
    .select()
    .from(dashboardActions)
    .where(
      and(
        eq(dashboardActions.guildId, guildId),
        eq(dashboardActions.id, actionId),
        inArray(dashboardActions.status, ["failed"]),
      ),
    );
  if (!old || old.kind.startsWith("staff_")) return null;
  const [copy] = await db
    .insert(dashboardActions)
    .values({
      guildId,
      kind: old.kind,
      payload: old.payload,
      requestedById: old.requestedById,
      requestedByName: old.requestedByName,
    })
    .returning({ id: dashboardActions.id });
  return copy?.id ?? null;
}
