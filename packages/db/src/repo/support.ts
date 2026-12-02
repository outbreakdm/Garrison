import { and, asc, desc, eq, sql } from "drizzle-orm";
import type { Db } from "../client";
import { type StaffNote, type StaffReply, staffNotes, staffReplies } from "../schema";

/** Staff support workflow (docs/ROADMAP.md S6): notes, saved replies, erasing a server. */

export function listStaffNotes(
  db: Db,
  targetKind: "guild" | "user",
  targetId: string,
): Promise<StaffNote[]> {
  return db
    .select()
    .from(staffNotes)
    .where(and(eq(staffNotes.targetKind, targetKind), eq(staffNotes.targetId, targetId)))
    .orderBy(desc(staffNotes.createdAt))
    .limit(50);
}

export async function addStaffNote(
  db: Db,
  note: {
    targetKind: "guild" | "user";
    targetId: string;
    body: string;
    staffId: string;
    staffName: string;
  },
) {
  await db.insert(staffNotes).values({
    ...note,
    body: note.body.slice(0, 1000),
    staffName: note.staffName.slice(0, 100),
  });
}

export function listStaffReplies(db: Db): Promise<StaffReply[]> {
  return db.select().from(staffReplies).orderBy(asc(staffReplies.title));
}

/** Add a saved reply, or change one (with its id). */
export async function saveStaffReply(
  db: Db,
  reply: { id?: string; title: string; body: string; helpUrl: string | null; updatedBy: string },
) {
  const values = {
    title: reply.title.slice(0, 100),
    body: reply.body.slice(0, 2000),
    helpUrl: reply.helpUrl?.slice(0, 300) || null,
    updatedBy: reply.updatedBy,
    updatedAt: new Date(),
  };
  if (reply.id) await db.update(staffReplies).set(values).where(eq(staffReplies.id, reply.id));
  else await db.insert(staffReplies).values(values);
}

export async function deleteStaffReply(db: Db, id: string) {
  await db.delete(staffReplies).where(eq(staffReplies.id, id));
}

/**
 * Erase a server's data at its owner's request (staff only, after Garrison left, never a
 * server paying through Stripe). Returns the rows removed. See migration 0111.
 */
export async function staffEraseGuild(db: Db, actorId: string, guildId: string) {
  const rows = (await db.execute(
    sql`select staff_erase_guild(${actorId}, ${guildId}) as removed`,
  )) as unknown as { removed: number }[] | { rows: { removed: number }[] };
  const row = Array.isArray(rows) ? rows[0] : rows.rows[0];
  return Number(row?.removed ?? 0);
}
