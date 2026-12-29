import { applyRankImport, getImportDraft, getRankImport, undoRankImport } from "@garrison/db";
import type { Guild, GuildMember } from "discord.js";
import { z } from "zod";
import type { BotContext } from "../../commands/types.js";

type Outcome = { ok: boolean; message: string };

const draftId = z.object({ draftId: z.string().uuid() });
const importId = z.object({ importId: z.string().uuid() });

/** Apply a previewed import. Manage Server is re-checked by the caller. */
export async function doRanksImport(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
): Promise<Outcome> {
  const p = draftId.safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const draft = await getImportDraft(ctx.db, guild.id, p.data.draftId);
  if (!draft) return { ok: false, message: "That preview expired. Upload the file again." };
  const saved = await applyRankImport(ctx.db, guild.id, {
    draftId: draft.id,
    source: draft.source as "csv" | "mee6" | "lurkr",
    mode: draft.mode as "keep_levels" | "keep_xp",
    keepHigher: draft.keepHigher,
    rows: draft.rows,
    byId: member.id,
    byName: member.displayName,
  });
  if (!saved) return { ok: false, message: "Couldn't apply that import. Try again." };
  return {
    ok: true,
    message: `Imported levels for ${saved.members} ${saved.members === 1 ? "member" : "members"}. Undo is on the Leveling page.`,
  };
}

export async function doRanksImportUndo(
  ctx: BotContext,
  guild: Guild,
  member: GuildMember,
  raw: unknown,
): Promise<Outcome> {
  const p = importId.safeParse(raw);
  if (!p.success) return { ok: false, message: "That request wasn't valid." };
  const row = await getRankImport(ctx.db, guild.id, p.data.importId);
  if (!row) return { ok: false, message: "That import isn't on this server." };
  const undone = await undoRankImport(ctx.db, guild.id, row.id, member.id);
  if (!undone)
    return {
      ok: false,
      message: "Only the latest import can be undone, and only once.",
    };
  return { ok: true, message: "Put back the XP that import replaced." };
}
