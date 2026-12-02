import { listStaffAudit } from "@garrison/db";
import type { Metadata } from "next";
import { formatShort, formatTime } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Audit · Staff" };

/** Where an audit row points, as a link when there's a page for it. */
function target(kind: string, id: string | null) {
  if (!id) return kind;
  if (kind === "guild") return <a href={`/staff/servers/${id}`}>{id}</a>;
  if (kind === "user") return <a href={`/staff/find?q=${id}`}>{id}</a>;
  if (kind === "error") return <a href={`/staff/errors/${encodeURIComponent(id)}`}>{id}</a>;
  return id;
}

/** Staff: what every staff member looked at and did, newest first (kept a year). */
export default async function StaffAuditPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff/audit");
  const writesOnly = (await searchParams).all !== "1";
  auditView(session, "page", "audit");
  const rows = await listStaffAudit(db, { writesOnly }, 200);

  return (
    <StaffShell
      username={session.username}
      current="/staff/audit"
      back="/staff/audit"
      title="Audit"
      intro="Every change made from the staff pages, and every staff page opened. Kept a year; nobody can edit or remove a row."
    >
      <nav className="staff-filter-links" aria-label="Show">
        <a href="/staff/audit" aria-current={writesOnly ? "page" : undefined}>
          Changes
        </a>
        <a href="/staff/audit?all=1" aria-current={writesOnly ? undefined : "page"}>
          Changes and page views
        </a>
      </nav>
      <section className="g-card table-wrap" aria-label="Audit">
        {rows.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Who</th>
                <th scope="col">Did</th>
                <th scope="col">About</th>
                <th scope="col">Detail</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td title={formatTime(r.createdAt)}>{formatShort(r.createdAt)}</td>
                  <td>{r.staffName}</td>
                  <td className="mono">{r.action}</td>
                  <td className="mono">{target(r.targetKind, r.targetId)}</td>
                  <td>{r.detail ?? ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">Nothing yet.</p>
        )}
      </section>
    </StaffShell>
  );
}
