import { and, desc, eq, isNull } from "drizzle-orm";
import type { Db } from "../client";
import type { ImportMode, ImportSource } from "../rank-import";
import {
  memberXp,
  type RankImportDraftRow,
  type RankImportSnapshot,
  rankImportDrafts,
  rankImports,
} from "../schema";

const DRAFT_TTL_MS = 30 * 60_000;

export async function saveImportDraft(
  db: Db,
  input: {
    guildId: string;
    source: ImportSource;
    mode: ImportMode;
    keepHigher: boolean;
    rows: RankImportDraftRow[];
    skipped: number;
    createdById: string;
  },
) {
  const [row] = await db
    .insert(rankImportDrafts)
    .values({
      guildId: input.guildId,
      source: input.source,
      mode: input.mode,
      keepHigher: input.keepHigher,
      rows: input.rows,
      skipped: input.skipped,
      createdById: input.createdById,
    })
    .returning();
  if (!row) throw new Error("Import draft insert returned no row");
  return row;
}

export async function getImportDraft(db: Db, guildId: string, id: string, now = new Date()) {
  const [row] = await db
    .select()
    .from(rankImportDrafts)
    .where(and(eq(rankImportDrafts.id, id), eq(rankImportDrafts.guildId, guildId)));
  if (!row) return null;
  if (row.appliedAt) return null;
  if (now.getTime() - row.createdAt.getTime() > DRAFT_TTL_MS) return null;
  return row;
}

export async function listRankImports(db: Db, guildId: string, limit = 8) {
  return db
    .select()
    .from(rankImports)
    .where(eq(rankImports.guildId, guildId))
    .orderBy(desc(rankImports.appliedAt))
    .limit(limit);
}

export async function getRankImport(db: Db, guildId: string, id: string) {
  const [row] = await db
    .select()
    .from(rankImports)
    .where(and(eq(rankImports.id, id), eq(rankImports.guildId, guildId)));
  return row ?? null;
}

export async function latestUndoableImport(db: Db, guildId: string) {
  const [row] = await db
    .select()
    .from(rankImports)
    .where(and(eq(rankImports.guildId, guildId), isNull(rankImports.undoneAt)))
    .orderBy(desc(rankImports.appliedAt))
    .limit(1);
  return row ?? null;
}

/**
 * Write mapped XP for each imported member. Saves what was there first, so undo
 * can put it back. Members already ahead keep their XP when keepHigher is on.
 */
export async function applyRankImport(
  db: Db,
  guildId: string,
  input: {
    draftId: string;
    source: ImportSource;
    mode: ImportMode;
    keepHigher: boolean;
    rows: RankImportDraftRow[];
    byId: string;
    byName: string;
  },
) {
  return db.transaction(async (tx) => {
    const [draft] = await tx
      .select()
      .from(rankImportDrafts)
      .where(and(eq(rankImportDrafts.id, input.draftId), eq(rankImportDrafts.guildId, guildId)))
      .for("update");
    if (!draft || draft.appliedAt) return null;

    const snapshot: RankImportSnapshot[] = [];
    let written = 0;
    for (const row of input.rows) {
      const [current] = await tx
        .select()
        .from(memberXp)
        .where(and(eq(memberXp.guildId, guildId), eq(memberXp.userId, row.userId)))
        .for("update");
      snapshot.push({
        userId: row.userId,
        existed: Boolean(current),
        xp: current?.xp ?? 0,
        level: current?.level ?? 0,
        messages: current?.messages ?? 0,
        username: current?.username ?? "",
      });
      if (input.keepHigher && current && current.xp >= row.xp) continue;
      const messages = Math.max(current?.messages ?? 0, row.messages ?? 0);
      const username = row.username || current?.username || "";
      await tx
        .insert(memberXp)
        .values({
          guildId,
          userId: row.userId,
          username,
          xp: row.xp,
          level: row.level,
          messages,
        })
        .onConflictDoUpdate({
          target: [memberXp.guildId, memberXp.userId],
          set: { xp: row.xp, level: row.level, messages, username },
        });
      written++;
    }

    const [saved] = await tx
      .insert(rankImports)
      .values({
        guildId,
        source: input.source,
        mode: input.mode,
        members: written,
        snapshot,
        appliedById: input.byId,
        appliedByName: input.byName,
      })
      .returning();
    await tx
      .update(rankImportDrafts)
      .set({ appliedAt: new Date() })
      .where(eq(rankImportDrafts.id, draft.id));
    return saved ?? null;
  });
}

/** Put back the XP this import replaced. Only the latest import that hasn't been undone. */
export async function undoRankImport(db: Db, guildId: string, importId: string, byId: string) {
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select()
      .from(rankImports)
      .where(and(eq(rankImports.id, importId), eq(rankImports.guildId, guildId)))
      .for("update");
    if (!row || row.undoneAt) return null;
    const [latest] = await tx
      .select({ id: rankImports.id })
      .from(rankImports)
      .where(and(eq(rankImports.guildId, guildId), isNull(rankImports.undoneAt)))
      .orderBy(desc(rankImports.appliedAt))
      .limit(1);
    if (latest?.id !== row.id) return null;

    for (const snap of row.snapshot) {
      if (!snap.existed) {
        await tx
          .update(memberXp)
          .set({ xp: 0, level: 0, messages: 0 })
          .where(and(eq(memberXp.guildId, guildId), eq(memberXp.userId, snap.userId)));
        continue;
      }
      await tx
        .update(memberXp)
        .set({
          xp: snap.xp,
          level: snap.level,
          messages: snap.messages,
          username: snap.username,
        })
        .where(and(eq(memberXp.guildId, guildId), eq(memberXp.userId, snap.userId)));
    }
    const [undone] = await tx
      .update(rankImports)
      .set({ undoneAt: new Date(), undoneById: byId })
      .where(eq(rankImports.id, row.id))
      .returning();
    return undone ?? null;
  });
}
