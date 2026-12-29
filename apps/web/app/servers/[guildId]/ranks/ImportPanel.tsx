import { getImportDraft, getMemberRank, latestUndoableImport, listRankImports } from "@garrison/db";
import { formatTime } from "@/components/format";
import { getDb } from "@/lib/db";
import { applyImport, previewImport, undoImport } from "./import-actions";

export async function ImportPanel({
  guildId,
  draftId,
  error,
  canManage,
}: {
  guildId: string;
  draftId: string | null;
  error: string | null;
  canManage: boolean;
}) {
  const db = await getDb();
  const [draft, latest, history] = await Promise.all([
    draftId ? getImportDraft(db, guildId, draftId) : Promise.resolve(null),
    latestUndoableImport(db, guildId),
    listRankImports(db, guildId),
  ]);
  const preview = draft
    ? await Promise.all(
        draft.rows.slice(0, 50).map(async (row) => {
          const current = await getMemberRank(db, guildId, row.userId);
          return { row, currentXp: current?.xp ?? 0, currentLevel: current?.level ?? 0 };
        }),
      )
    : [];

  return (
    <>
      <section className="g-card card-col" id="import" aria-labelledby="import-title">
        <div className="card-head">
          <h2 className="card-title" id="import-title">
            Import levels
          </h2>
        </div>
        <p className="g-help">
          Bring XP over from MEE6, Lurkr, or a CSV so members keep their progress. Only
          administrators can preview and apply an import.
        </p>
        {error ? (
          <div className="notice" role="alert">
            {error}
          </div>
        ) : null}
        {!canManage ? (
          <p className="g-help">Ask an administrator to import levels.</p>
        ) : (
          <form action={previewImport} className="card-col">
            <input type="hidden" name="guildId" value={guildId} />
            <label className="g-field">
              <span>Source</span>
              <select className="g-input" name="source" defaultValue="csv">
                <option value="csv">CSV file</option>
                <option value="mee6">MEE6 public leaderboard</option>
                <option value="lurkr">Lurkr JSON export</option>
              </select>
            </label>
            <label className="g-field">
              <span>How to map</span>
              <select className="g-input" name="mode" defaultValue="keep_levels">
                <option value="keep_levels">Keep levels (map onto Garrison's curve)</option>
                <option value="keep_xp">Keep XP (level follows Garrison's curve)</option>
              </select>
            </label>
            <label className="g-field">
              <span>
                <input type="checkbox" name="keepHigher" defaultChecked /> Keep a member's current
                XP when it's already higher
              </span>
            </label>
            <label className="g-field">
              <span>CSV or Lurkr JSON</span>
              <input
                className="g-input"
                type="file"
                name="file"
                accept=".csv,.json,text/csv,application/json"
              />
            </label>
            <p className="g-help">
              CSV header: <code>user_id,level,xp,username</code>. user_id is required, plus level,
              xp, or both. Lurkr: Danger Zone → Download Leveling Data. MEE6: turn on Make my
              server's leaderboard public, then preview; no file needed. Arcane, AmariBot and Tatsu
              have no public export without credentials, so use a CSV.
            </p>
            <button type="submit" className="g-btn g-btn--primary">
              Preview import
            </button>
          </form>
        )}
      </section>

      {draft ? (
        <section className="g-card table-card" id="preview" aria-labelledby="preview-title">
          <div className="table-card__head card-head">
            <h2 className="card-title" id="preview-title">
              Preview <span className="count">{draft.rows.length}</span>
            </h2>
            <span className="g-help">
              {draft.source} · {draft.mode === "keep_levels" ? "keeping levels" : "keeping XP"}
              {draft.skipped ? ` · ${draft.skipped} rows skipped` : ""}
            </span>
          </div>
          <ol className="import-preview">
            <li className="import-preview__row import-preview__row--head" aria-hidden="true">
              <span className="g-label">Member</span>
              <span className="g-label">Now</span>
              <span className="g-label">After</span>
            </li>
            {preview.map(({ row, currentXp, currentLevel }) => (
              <li key={row.userId} className="import-preview__row">
                <span>{row.username || `Member ${row.userId.slice(-4)}`}</span>
                <span>
                  Lv {currentLevel} · {currentXp.toLocaleString("en-US")} XP
                </span>
                <span>
                  Lv {row.level} · {row.xp.toLocaleString("en-US")} XP
                </span>
              </li>
            ))}
          </ol>
          {draft.rows.length > 50 ? (
            <p className="g-help">Showing the first 50 of {draft.rows.length} members.</p>
          ) : null}
          {canManage ? (
            <form action={applyImport} className="card-col">
              <input type="hidden" name="guildId" value={guildId} />
              <input type="hidden" name="draftId" value={draft.id} />
              <button type="submit" className="g-btn g-btn--primary">
                Apply import
              </button>
            </form>
          ) : null}
        </section>
      ) : null}

      {latest && canManage ? (
        <section className="g-card card-col" aria-labelledby="undo-import-title">
          <div className="card-head">
            <h2 className="card-title" id="undo-import-title">
              Undo last import
            </h2>
          </div>
          <p className="g-help">
            Applied {formatTime(latest.appliedAt)} · {latest.members} members. Undo puts back the XP
            that import replaced.
          </p>
          <form action={undoImport}>
            <input type="hidden" name="guildId" value={guildId} />
            <button type="submit" className="g-btn g-btn--secondary">
              Undo import
            </button>
          </form>
        </section>
      ) : null}

      {history.length ? (
        <section className="g-card card-col">
          <h2 className="card-title">Recent imports</h2>
          <ul>
            {history.map((row) => (
              <li key={row.id}>
                {formatTime(row.appliedAt)} · {row.source} · {row.members} members
                {row.undoneAt ? " · undone" : ""}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
