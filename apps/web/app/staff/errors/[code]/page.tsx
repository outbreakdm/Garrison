import { getErrorsByCode, listErrors } from "@garrison/db";
import type { Metadata } from "next";
import { formatTime } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Error · Staff" };

/** Log data is JSON; show it indented when it is. */
function pretty(detail: string | null) {
  if (!detail) return "";
  try {
    return JSON.stringify(JSON.parse(detail), null, 2);
  } catch {
    return detail;
  }
}

/** Staff: one error by its reference, with the rest of the same problem. */
export default async function StaffErrorPage({ params }: { params: Promise<{ code: string }> }) {
  const { code: raw } = await params;
  const code = decodeURIComponent(raw).slice(0, 40);
  const here = `/staff/errors/${encodeURIComponent(code)}`;
  const { session, db } = await requireStaff(here);
  auditView(session, "error", code);
  const events = await getErrorsByCode(db, code);
  const first = events[0];
  const same = first
    ? await listErrors(
        db,
        { since: new Date(Date.now() - 30 * 86_400_000), fingerprint: first.fingerprint },
        20,
      )
    : [];

  return (
    <StaffShell
      username={session.username}
      current="/staff/errors"
      back={here}
      title={`Reference ${code}`}
      intro={
        first
          ? `${first.source === "web" ? "Dashboard" : "Bot"} ${first.level === "error" ? "error" : "warning"}, ${formatTime(first.createdAt)}.`
          : "No error with this reference in the last 30 days. Check the characters; it may also be older than that."
      }
    >
      {events.map((e) => (
        <section key={e.id} className="g-card card-col" aria-label={`Error ${e.code}`}>
          <h2 className="card-title">{e.message}</h2>
          <dl className="staff-kv">
            <div>
              <dt>When</dt>
              <dd>{formatTime(e.createdAt)}</dd>
            </div>
            <div>
              <dt>Where</dt>
              <dd className="mono">{e.context ?? "—"}</dd>
            </div>
            <div>
              <dt>Server</dt>
              <dd className="mono">
                {e.guildId ? <a href={`/staff/servers/${e.guildId}`}>{e.guildId}</a> : "—"}
              </dd>
            </div>
            <div>
              <dt>User</dt>
              <dd className="mono">
                {e.userId ? <a href={`/staff/find?q=${e.userId}`}>{e.userId}</a> : "—"}
              </dd>
            </div>
            <div>
              <dt>Version</dt>
              <dd className="mono">{e.release ?? "—"}</dd>
            </div>
          </dl>
          {e.detail ? <pre className="staff-pre">{pretty(e.detail)}</pre> : null}
        </section>
      ))}
      {first ? (
        <section className="g-card card-col" aria-label="The same problem">
          <div className="table-card__head">
            <h2 className="card-title">The same problem, last 30 days</h2>
            <a
              className="g-btn g-btn--ghost g-btn--sm"
              href={`/staff/errors?fp=${first.fingerprint}&days=30`}
            >
              See all
            </a>
          </div>
          <ul className="staff-list">
            {same.map((s) => (
              <li key={s.id}>
                <a className="mono" href={`/staff/errors/${encodeURIComponent(s.code)}`}>
                  {s.code}
                </a>
                <span className="muted">{formatTime(s.createdAt)}</span>
                <span className="mono">{s.guildId ?? ""}</span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </StaffShell>
  );
}
