"use server";

import {
  defaultImportMode,
  getImportDraft,
  IMPORT_MAX_BYTES,
  isImportMode,
  isImportSource,
  latestUndoableImport,
  mapImportedRows,
  parseImportCsv,
  parseImportJson,
  queueDashboardAction,
  saveImportDraft,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { wakeBot } from "@/lib/bot";
import { getDb } from "@/lib/db";
import { fetchMee6Leaderboard } from "@/lib/mee6";
import { checkGuildAccess } from "@/lib/session";

const back = (guildId: string, draft?: string) =>
  `/servers/${guildId}/ranks?tab=import${draft ? `&draft=${draft}` : ""}`;

async function manager(guildId: string) {
  const access = await checkGuildAccess(guildId, "manager", "ranks");
  if (!access) redirect("/servers");
  return access;
}

async function storePreview(
  guildId: string,
  userId: string,
  source: "csv" | "mee6" | "lurkr",
  mode: "keep_levels" | "keep_xp",
  keepHigher: boolean,
  rows: ReturnType<typeof mapImportedRows>,
  skipped: number,
) {
  const draft = await saveImportDraft(await getDb(), {
    guildId,
    source,
    mode,
    keepHigher,
    rows,
    skipped,
    createdById: userId,
  });
  redirect(`${back(guildId, draft.id)}#preview`);
}

export async function previewImport(form: FormData) {
  const guildId = String(form.get("guildId") ?? "");
  const { guild, session } = await manager(guildId);
  const sourceRaw = String(form.get("source") ?? "csv");
  const source = isImportSource(sourceRaw) ? sourceRaw : "csv";
  const modeRaw = String(form.get("mode") ?? "");
  const mode = isImportMode(modeRaw) ? modeRaw : defaultImportMode(source);
  const keepHigher = form.get("keepHigher") === "on";

  if (source === "mee6") {
    const fetched = await fetchMee6Leaderboard(guild.id);
    if (!fetched.ok)
      redirect(`${back(guild.id)}&error=${encodeURIComponent(fetched.error)}#import`);
    const rows = mapImportedRows(fetched.rows, "mee6", mode);
    if (!rows.length)
      redirect(
        `${back(guild.id)}&error=${encodeURIComponent("Nothing to import from MEE6.")}#import`,
      );
    await storePreview(guild.id, session.userId, "mee6", mode, keepHigher, rows, fetched.skipped);
  }

  const file = form.get("file");
  if (!(file instanceof File) || !file.size)
    redirect(`${back(guild.id)}&error=${encodeURIComponent("Choose a CSV or JSON file.")}#import`);
  if (file.size > IMPORT_MAX_BYTES)
    redirect(`${back(guild.id)}&error=${encodeURIComponent("That file is over 2 MB.")}#import`);
  const text = await file.text();
  let parsed: ReturnType<typeof parseImportCsv>;
  if (source === "lurkr" || file.name.toLowerCase().endsWith(".json")) {
    try {
      parsed = parseImportJson(JSON.parse(text) as unknown);
    } catch {
      redirect(
        `${back(guild.id)}&error=${encodeURIComponent("That JSON file couldn't be read.")}#import`,
      );
    }
  } else parsed = parseImportCsv(text);
  if (!parsed.ok) redirect(`${back(guild.id)}&error=${encodeURIComponent(parsed.error)}#import`);
  const usedSource =
    source === "lurkr" || file.name.toLowerCase().endsWith(".json") ? "lurkr" : "csv";
  const rows = mapImportedRows(parsed.rows, usedSource, mode);
  if (!rows.length)
    redirect(
      `${back(guild.id)}&error=${encodeURIComponent("No members in that file could be mapped.")}#import`,
    );
  await storePreview(guild.id, session.userId, usedSource, mode, keepHigher, rows, parsed.skipped);
}

export async function applyImport(form: FormData) {
  const guildId = String(form.get("guildId") ?? "");
  const { guild, session } = await manager(guildId);
  const draftId = String(form.get("draftId") ?? "");
  const draft = await getImportDraft(await getDb(), guild.id, draftId);
  if (!draft)
    redirect(
      `${back(guild.id)}&error=${encodeURIComponent("That preview expired. Upload the file again.")}#import`,
    );
  const queued = await queueDashboardAction(
    await getDb(),
    guild.id,
    { id: session.userId, name: session.username },
    { kind: "ranks_import", payload: { draftId: draft.id } },
  );
  wakeBot();
  if (!queued.ok)
    redirect(
      `${back(guild.id, draft.id)}&error=${encodeURIComponent("Couldn't queue that import. Try again.")}#preview`,
    );
  redirect(`${back(guild.id)}&queued=ranks_import#requests`);
}

export async function undoImport(form: FormData) {
  const guildId = String(form.get("guildId") ?? "");
  const { guild, session } = await manager(guildId);
  const latest = await latestUndoableImport(await getDb(), guild.id);
  if (!latest)
    redirect(`${back(guild.id)}&error=${encodeURIComponent("There's no import to undo.")}#import`);
  const queued = await queueDashboardAction(
    await getDb(),
    guild.id,
    { id: session.userId, name: session.username },
    { kind: "ranks_import_undo", payload: { importId: latest.id } },
  );
  wakeBot();
  if (!queued.ok)
    redirect(
      `${back(guild.id)}&error=${encodeURIComponent("Couldn't queue that undo. Try again.")}#import`,
    );
  redirect(`${back(guild.id)}&queued=ranks_import_undo#requests`);
}
