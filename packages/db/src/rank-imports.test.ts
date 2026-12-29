import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { xpToReachLevel } from "./rank-import";
import { upsertGuild } from "./repo/guilds";
import { applyRankImport, saveImportDraft, undoRankImport } from "./repo/rank-imports";
import { getMemberRank } from "./repo/ranks";
import { createTestDb } from "./testing";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const G = "970";
const A = "700000000000000001";

beforeAll(async () => {
  ({ db, exec, close } = await createTestDb());
  await exec("SET ROLE garrison_bot");
  await upsertGuild(db, { id: G, name: "Import" });
});
afterAll(() => close());

describe("rank imports, as garrison_bot", () => {
  it("writes mapped XP, then undo puts the old XP back", async () => {
    await exec("RESET ROLE");
    const draft = await saveImportDraft(db, {
      guildId: G,
      source: "csv",
      mode: "keep_levels",
      keepHigher: false,
      rows: [
        {
          userId: A,
          username: "kel",
          sourceLevel: 3,
          sourceXp: null,
          messages: 9,
          xp: xpToReachLevel(3),
          level: 3,
        },
      ],
      skipped: 0,
      createdById: "1",
    });
    await exec("SET ROLE garrison_bot");
    const saved = await applyRankImport(db, G, {
      draftId: draft.id,
      source: "csv",
      mode: "keep_levels",
      keepHigher: false,
      rows: draft.rows,
      byId: "1",
      byName: "staff",
    });
    expect(saved?.members).toBe(1);
    expect(await getMemberRank(db, G, A)).toMatchObject({ xp: xpToReachLevel(3), level: 3 });
    const undone = await undoRankImport(db, G, saved?.id ?? "", "1");
    expect(undone?.undoneAt).toBeTruthy();
    expect(await getMemberRank(db, G, A)).toMatchObject({ xp: 0, level: 0 });
  });
});
