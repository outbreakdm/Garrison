import { findServers, getStaffServer, readRefCode, readWebRef } from "@garrison/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatShort } from "@/components/format";
import { StaffSearch } from "@/components/StaffSearch";
import { StaffShell } from "@/components/StaffShell";
import { isSnowflake } from "@/lib/security";
import { auditView, requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Find · Staff" };

/**
 * Staff: one box for everything. An error reference opens that error; a server ID opens the
 * server; any other Discord ID opens that person; anything else searches server names.
 */
export default async function StaffFindPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff/find");
  const q = ((await searchParams).q ?? "").trim().slice(0, 100);
  if (q) {
    if (isSnowflake(q)) {
      if (await getStaffServer(db, q)) redirect(`/staff/servers/${q}`);
      // People get their own page in S3; until then, their errors.
      redirect(`/staff/errors?user=${q}&days=30`);
    }
    const ref = readRefCode(q) ?? readWebRef(q);
    if (ref) redirect(`/staff/errors/${encodeURIComponent(ref)}`);
  }
  auditView(session, "page", "find", q || undefined);
  const servers = q ? await findServers(db, q) : [];

  return (
    <StaffShell
      username={session.username}
      current="/staff"
      back={`/staff/find?q=${encodeURIComponent(q)}`}
      title={q ? `Servers named “${q}”` : "Find"}
      intro="A server ID or name, a Discord user ID, or an error reference."
    >
      <StaffSearch value={q} />
      {q ? (
        <section className="g-card table-wrap" aria-label="Servers">
          {servers.length ? (
            <table className="g-table">
              <thead>
                <tr>
                  <th scope="col">Server</th>
                  <th scope="col">Garrison joined</th>
                  <th scope="col">Now</th>
                </tr>
              </thead>
              <tbody>
                {servers.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <a href={`/staff/servers/${s.id}`}>{s.name}</a>
                      <br />
                      <span className="g-help mono">{s.id}</span>
                    </td>
                    <td>{formatShort(s.joinedAt)}</td>
                    <td>
                      {s.leftAt ? (
                        <span className="g-badge g-badge--off">Left {formatShort(s.leftAt)}</span>
                      ) : (
                        <span className="g-badge g-badge--go">In the server</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted staff-empty">No server Garrison knows has that in its name.</p>
          )}
        </section>
      ) : null}
    </StaffShell>
  );
}
