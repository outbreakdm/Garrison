import { listErrorGroups, listErrors, listReleases, readRefCode, readWebRef } from "@garrison/db";
import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { formatShort, formatTime } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { isSnowflake } from "@/lib/security";
import { auditView, requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "Errors · Staff" };

const DAYS = [1, 7, 30] as const;

/** Staff: the bot's and the dashboard's errors, grouped by problem (docs/ROADMAP.md S1). */
export default async function StaffErrorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff/errors");
  const q = await searchParams;
  auditView(session, "page", "errors");
  if (q.ref) {
    const code = readRefCode(q.ref) ?? readWebRef(q.ref);
    if (code) redirect(`/staff/errors/${encodeURIComponent(code)}`);
  }
  const days = DAYS.find((d) => String(d) === q.days) ?? 1;
  const source = q.source === "bot" || q.source === "web" ? q.source : undefined;
  const level = q.level === "error" || q.level === "warn" ? q.level : undefined;
  const guildId = q.server && isSnowflake(q.server) ? q.server : undefined;
  const userId = q.user && isSnowflake(q.user) ? q.user : undefined;
  const fingerprint = q.fp && /^[0-9a-f]{16}$/.test(q.fp) ? q.fp : undefined;
  const since = new Date(Date.now() - days * 86_400_000);
  const filter = { since, source, level, guildId, userId, fingerprint } as const;
  const [groups, single, releases] = await Promise.all([
    fingerprint ? Promise.resolve([]) : listErrorGroups(db, filter),
    fingerprint ? listErrors(db, filter, 100) : Promise.resolve([]),
    listReleases(db, 1),
  ]);
  // A problem first seen after the newest version started is likely that version's.
  const latest = releases[0];
  const total = groups.reduce((n, g) => n + g.count, 0);
  const link = (over: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    const all = {
      days: String(days),
      source,
      level,
      server: guildId,
      user: userId,
      fp: fingerprint,
      ...over,
    };
    for (const [k, v] of Object.entries(all)) if (v) p.set(k, v);
    return `/staff/errors?${p}`;
  };

  return (
    <StaffShell
      username={session.username}
      current="/staff/errors"
      back="/staff/errors"
      title="Errors"
      intro="Warnings and errors from the bot and the dashboard, kept 30 days. Members see a reference in Discord (six characters) or on the dashboard's error card (digits)."
    >
      <form className="g-card filter-row staff-filter" method="get" action="/staff/errors">
        <label className="g-field" htmlFor="ref">
          <span>Reference</span>
          <input className="g-input mono" id="ref" name="ref" placeholder="K7QX2M" maxLength={40} />
        </label>
        <label className="g-field" htmlFor="server">
          <span>Server ID</span>
          <input
            className="g-input mono"
            id="server"
            name="server"
            inputMode="numeric"
            maxLength={20}
            defaultValue={guildId}
          />
        </label>
        {userId ? <input type="hidden" name="user" value={userId} /> : null}
        <label className="g-field" htmlFor="days">
          <span>Last</span>
          <select className="g-input" id="days" name="days" defaultValue={String(days)}>
            {DAYS.map((d) => (
              <option key={d} value={d}>
                {d === 1 ? "24 hours" : `${d} days`}
              </option>
            ))}
          </select>
        </label>
        <label className="g-field" htmlFor="source">
          <span>From</span>
          <select className="g-input" id="source" name="source" defaultValue={source ?? ""}>
            <option value="">Bot and dashboard</option>
            <option value="bot">Bot</option>
            <option value="web">Dashboard</option>
          </select>
        </label>
        <label className="g-field" htmlFor="level">
          <span>Level</span>
          <select className="g-input" id="level" name="level" defaultValue={level ?? ""}>
            <option value="">Errors and warnings</option>
            <option value="error">Errors</option>
            <option value="warn">Warnings</option>
          </select>
        </label>
        <button type="submit" className="g-btn g-btn--primary">
          Show
        </button>
      </form>

      {fingerprint ? (
        <section className="g-card table-wrap" aria-label="This problem, one by one">
          <div className="table-card__head">
            <h2 className="card-title">
              This problem <span className="count">{single.length}</span>
            </h2>
            <a className="g-btn g-btn--ghost g-btn--sm" href={link({ fp: undefined })}>
              All problems
            </a>
          </div>
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Reference</th>
                <th scope="col">Server</th>
                <th scope="col">User</th>
                <th scope="col">Message</th>
              </tr>
            </thead>
            <tbody>
              {single.map((e) => (
                <tr key={e.id}>
                  <td title={formatTime(e.createdAt)}>{formatShort(e.createdAt)}</td>
                  <td>
                    <a className="mono" href={`/staff/errors/${encodeURIComponent(e.code)}`}>
                      {e.code}
                    </a>
                  </td>
                  <td className="mono">{e.guildId ?? ""}</td>
                  <td className="mono">{e.userId ?? ""}</td>
                  <td>{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : (
        <section className="g-card table-wrap" aria-label="Problems">
          <div className="table-card__head">
            <h2 className="card-title">
              Problems <span className="count">{groups.length}</span>
            </h2>
            <span className="muted">{total} in all</span>
          </div>
          {groups.length ? (
            <table className="g-table">
              <thead>
                <tr>
                  <th scope="col">Last seen</th>
                  <th scope="col">Where</th>
                  <th scope="col">Message</th>
                  <th scope="col">Times</th>
                  <th scope="col">Servers</th>
                  <th scope="col">Users</th>
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.fingerprint}>
                    <td title={`First seen ${formatTime(g.firstAt)}`}>{formatShort(g.lastAt)}</td>
                    <td>
                      <span
                        className={`g-badge ${g.level === "error" ? "g-badge--alert" : "g-badge--caution"}`}
                      >
                        {g.source === "web" ? "Dashboard" : "Bot"}
                      </span>{" "}
                      <span className="mono">{g.context ?? ""}</span>
                      {latest && g.firstAt >= latest.firstSeenAt ? (
                        <>
                          {" "}
                          <span
                            className="g-badge g-badge--intel"
                            title={`First seen after ${latest.version} started`}
                          >
                            New
                          </span>
                        </>
                      ) : null}
                    </td>
                    <td>
                      <a href={link({ fp: g.fingerprint })}>{g.message}</a>
                      <br />
                      <a
                        className="g-help mono"
                        href={`/staff/errors/${encodeURIComponent(g.lastCode)}`}
                      >
                        Latest {g.lastCode}
                      </a>
                    </td>
                    <td>{g.count}</td>
                    <td>{g.servers}</td>
                    <td>{g.users}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          ) : (
            <p className="muted staff-empty">Nothing in this window.</p>
          )}
        </section>
      )}
    </StaffShell>
  );
}
