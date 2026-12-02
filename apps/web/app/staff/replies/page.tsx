import { listStaffReplies } from "@garrison/db";
import type { Metadata } from "next";
import { formatShort } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";
import { staffReplyAction } from "../support-actions";

export const metadata: Metadata = { title: "Replies · Staff" };

const DONE: Record<string, { text: string; ok: boolean }> = {
  saved: { text: "Saved.", ok: true },
  deleted: { text: "Deleted.", ok: true },
  bad: {
    text: "A reply needs a title and text; a help link starts with https:// or /.",
    ok: false,
  },
};

/** Staff: saved replies for common fixes, to copy into the support server (S6). */
export default async function StaffRepliesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff/replies");
  auditView(session, "page", "replies");
  const { done } = await searchParams;
  const replies = await listStaffReplies(db);
  const note = done ? DONE[done] : undefined;

  return (
    <StaffShell
      username={session.username}
      current="/staff/replies"
      back="/staff/replies"
      title="Saved replies"
      intro="Answers to the questions that keep coming up. Copy one into the support server, then adjust it to the person."
    >
      {note ? (
        <div className={`notice${note.ok ? " notice--ok" : ""}`} role="status">
          {note.text}
        </div>
      ) : null}
      {replies.map((r) => (
        <details key={r.id} className="g-card card-col staff-reply">
          <summary className="card-title">{r.title}</summary>
          <textarea className="g-input staff-reply__text" readOnly rows={5} defaultValue={r.body} />
          {r.helpUrl ? (
            <p className="g-help">
              Help page: <a href={r.helpUrl}>{r.helpUrl}</a>
            </p>
          ) : null}
          <p className="g-help">
            Last changed {formatShort(r.updatedAt)} by {r.updatedBy}
          </p>
          <details className="staff-reply__edit">
            <summary className="g-help">Edit or delete</summary>
            <form action={staffReplyAction} className="card-col">
              <input type="hidden" name="id" value={r.id} />
              <label className="g-field" htmlFor={`title-${r.id}`}>
                <span>Title</span>
                <input
                  className="g-input"
                  id={`title-${r.id}`}
                  name="title"
                  maxLength={100}
                  defaultValue={r.title}
                  required
                />
              </label>
              <label className="g-field" htmlFor={`body-${r.id}`}>
                <span>Text</span>
                <textarea
                  className="g-input"
                  id={`body-${r.id}`}
                  name="body"
                  maxLength={2000}
                  rows={5}
                  defaultValue={r.body}
                  required
                />
              </label>
              <label className="g-field" htmlFor={`help-${r.id}`}>
                <span>Help page (optional)</span>
                <input
                  className="g-input"
                  id={`help-${r.id}`}
                  name="helpUrl"
                  maxLength={300}
                  defaultValue={r.helpUrl ?? ""}
                />
              </label>
              <div className="filter-row">
                <button type="submit" className="g-btn g-btn--secondary">
                  Save
                </button>
                <button
                  type="submit"
                  name="op"
                  value="delete"
                  className="g-btn g-btn--ghost"
                  formNoValidate
                >
                  Delete
                </button>
              </div>
            </form>
          </details>
        </details>
      ))}
      <section className="g-card card-col" aria-labelledby="new-title">
        <h2 className="card-title" id="new-title">
          New reply
        </h2>
        <form action={staffReplyAction} className="card-col">
          <label className="g-field" htmlFor="new-title-input">
            <span>Title</span>
            <input className="g-input" id="new-title-input" name="title" maxLength={100} required />
          </label>
          <label className="g-field" htmlFor="new-body">
            <span>Text</span>
            <textarea
              className="g-input"
              id="new-body"
              name="body"
              maxLength={2000}
              rows={5}
              required
            />
          </label>
          <label className="g-field" htmlFor="new-help">
            <span>Help page (optional)</span>
            <input className="g-input" id="new-help" name="helpUrl" maxLength={300} />
          </label>
          <div>
            <button type="submit" className="g-btn g-btn--primary">
              Add reply
            </button>
          </div>
        </form>
      </section>
    </StaffShell>
  );
}
