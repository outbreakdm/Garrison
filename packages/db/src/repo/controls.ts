import { asc, desc, sql } from "drizzle-orm";
import type { Db } from "../client";
import {
  type PlatformBlock,
  type PlatformNotice,
  type PlatformSwitch,
  platformBlocks,
  platformNotice,
  platformSwitches,
} from "../schema";

/** Staff controls (docs/ROADMAP.md S5): kill switches, the banner, blocks. */

/** Every active switch, the ones for every server first. */
export function listSwitches(db: Db): Promise<PlatformSwitch[]> {
  return db
    .select()
    .from(platformSwitches)
    .orderBy(asc(platformSwitches.guildId), asc(platformSwitches.area));
}

/** Pause (or resume) an area for every server (guildId "") or one. Staff only. */
export async function staffSetSwitch(
  db: Db,
  actorId: string,
  area: string,
  guildId: string,
  paused: boolean,
  why: string,
) {
  await db.execute(
    sql`select staff_set_switch(${actorId}, ${area}, ${guildId}, ${paused}, ${why})`,
  );
}

/** The banner, if one is up now. */
export async function getNotice(db: Db, now = new Date()): Promise<PlatformNotice | null> {
  const [row] = await db.select().from(platformNotice);
  if (!row || (row.until && row.until <= now)) return null;
  return row;
}

/** Put up (or, with an empty message, take down) the banner. Staff only. */
export async function staffSetNotice(
  db: Db,
  actorId: string,
  message: string,
  tone: "info" | "warn",
  until: Date | null,
) {
  await db.execute(
    sql`select staff_set_notice(${actorId}, ${message}, ${tone}, ${until ? until.toISOString() : null}::timestamptz)`,
  );
}

export function listBlocks(db: Db): Promise<PlatformBlock[]> {
  return db.select().from(platformBlocks).orderBy(desc(platformBlocks.setAt));
}

/** Block (or unblock) a server or a person. Staff only; staff can't be blocked. */
export async function staffSetBlock(
  db: Db,
  actorId: string,
  kind: "guild" | "user",
  targetId: string,
  blocked: boolean,
  why: string,
) {
  await db.execute(
    sql`select staff_set_block(${actorId}, ${kind}, ${targetId}, ${blocked}, ${why})`,
  );
}
