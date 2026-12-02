import type { StaffNote } from "@garrison/db";
import { staffAddNoteAction } from "@/app/staff/support-actions";
import { formatShort, formatTime } from "@/components/format";

/** Staff notes about a server or a person, newest first, and a box to add one (S6). */
export function StaffNotes({
  kind,
  id,
  notes,
}: {
  kind: "guild" | "user";
  id: string;
  notes: StaffNote[];
}) {
  return (
    <section className="g-card card-col" id="notes" aria-labelledby="notes-title">
      <h2 className="card-title" id="notes-title">
        Staff notes <span className="count">{notes.length}</span>
      </h2>
      {notes.length ? (
        <ul className="staff-list staff-notes">
          {notes.map((n) => (
            <li key={n.id}>
              <span className="muted" title={formatTime(n.createdAt)}>
                {formatShort(n.createdAt)} · {n.staffName}
              </span>
              <span>{n.body}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">None yet. Notes stay as written; add a new one to correct one.</p>
      )}
      <form action={staffAddNoteAction} className="filter-row">
        <input type="hidden" name="kind" value={kind} />
        <input type="hidden" name="id" value={id} />
        <label className="g-field staff-grow" htmlFor="note-body">
          <span>Add a note</span>
          <input
            className="g-input"
            id="note-body"
            name="body"
            maxLength={1000}
            placeholder="Had the role order problem on Dec 2; fixed by moving Garrison's role up"
            required
          />
        </label>
        <button type="submit" className="g-btn g-btn--secondary">
          Add note
        </button>
      </form>
    </section>
  );
}
