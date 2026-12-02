import {
  getStaffPerson,
  listAgencyPlans,
  listErrors,
  listStaffAudit,
  listStaffNotes,
} from "@garrison/db";
import type { Metadata } from "next";
import { formatShort, formatTime } from "@/components/format";
import { StaffNotes } from "@/components/StaffNotes";
import { StaffSearch } from "@/components/StaffSearch";
import { StaffShell } from "@/components/StaffShell";
import { isSnowflake } from "@/lib/security";
import { auditView, requireStaff } from "@/lib/staff";
import { staffBlockAction } from "../../controls/actions";
import { staffEraseUserAction } from "../../support-actions";

const DONE: Record<string, { text: string; ok: boolean }> = {
  noted: { text: "Note added.", ok: true },
  note_empty: { text: "Write the note first.", ok: false },
  erased: {
    text: "Erased what Garrison keeps that is theirs, as Erase your data does.",
    ok: true,
  },
  erase_confirm: { text: "Type their ID again to erase their data.", ok: false },
};

export const metadata: Metadata = { title: "Person · Staff" };

/**
 * Staff: what Garrison holds about one Discord user, for support (docs/ROADMAP.md S3). Their
 * dashboard sign-ins, linked accounts, votes, Agency plans, the servers they changed or asked
 * the bot something in, and their errors. Nothing they wrote in a server.
 */
export default async function StaffPersonPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { userId } = await params;
  const { done } = await searchParams;
  const note = done ? DONE[done] : undefined;
  const here = `/staff/users/${userId}`;
  const { session, db } = await requireStaff(here);
  if (!isSnowflake(userId))
    return (
      <StaffShell
        username={session.username}
        current="/staff"
        back={here}
        title="Not a Discord ID"
        intro="A Discord user ID is 17 to 20 digits."
      >
        <StaffSearch />
      </StaffShell>
    );
  auditView(session, "user", userId);
  const since30 = new Date(Date.now() - 30 * 86_400_000);
  const [person, agencies, errors, audit, notes] = await Promise.all([
    getStaffPerson(db, userId),
    listAgencyPlans(db, userId),
    listErrors(db, { since: since30, userId }, 20),
    listStaffAudit(db, { targetKind: "user", targetId: userId, writesOnly: true }, 15),
    listStaffNotes(db, "user", userId),
  ]);
  const known =
    person.sessions.length ||
    person.servers.length ||
    person.votes.length ||
    person.linked.length ||
    agencies.length ||
    errors.length;

  return (
    <StaffShell
      username={session.username}
      current="/staff"
      back={here}
      title={person.username ?? "Unknown person"}
      intro={
        <>
          <span className="mono">{userId}</span>
          {known
            ? ""
            : " · Garrison has no record of this person: no sign-in, vote, request or error."}
        </>
      }
    >
      {note ? (
        <div className={`notice${note.ok ? " notice--ok" : ""}`} role="status">
          {note.text}
        </div>
      ) : null}
      <dl className="staff-counts">
        <div>
          <dt>Signed in now</dt>
          <dd>{person.sessions.filter((x) => x.live).length}</dd>
        </div>
        <div>
          <dt>Servers acted in</dt>
          <dd>{person.servers.length}</dd>
        </div>
        <div>
          <dt>Votes</dt>
          <dd>{person.votes.length}</dd>
        </div>
        <div>
          <dt>Agency plans</dt>
          <dd>{agencies.length}</dd>
        </div>
        <div>
          <dt>Errors · 30 days</dt>
          <dd>{errors.length >= 20 ? "20+" : errors.length}</dd>
        </div>
      </dl>

      <section className="g-card table-wrap" aria-labelledby="servers-title">
        <div className="table-card__head">
          <h2 className="card-title" id="servers-title">
            Servers they changed or made requests in
          </h2>
          <span className="muted">From the dashboard, newest first</span>
        </div>
        {person.servers.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Server</th>
                <th scope="col">Settings changes</th>
                <th scope="col">Requests</th>
                <th scope="col">Last</th>
              </tr>
            </thead>
            <tbody>
              {person.servers.map((s) => (
                <tr key={s.guildId}>
                  <td>
                    <a href={`/staff/servers/${s.guildId}`}>{s.name}</a>
                    {s.left ? <span className="muted"> · Garrison left</span> : null}
                  </td>
                  <td>{s.changes}</td>
                  <td>{s.requests}</td>
                  <td title={formatTime(s.lastAt)}>{formatShort(s.lastAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">None.</p>
        )}
      </section>

      <div className="staff-grid">
        <section className="g-card card-col" aria-labelledby="signins-title">
          <h2 className="card-title" id="signins-title">
            Dashboard sign-ins
          </h2>
          {person.sessions.length ? (
            <ul className="staff-list">
              {person.sessions.map((x) => (
                <li key={`${x.createdAt.toISOString()}-${x.lastSeenAt.toISOString()}`}>
                  <span className={`g-badge ${x.live ? "g-badge--go" : "g-badge--off"}`}>
                    {x.live ? "Live" : x.revokedAt ? "Signed out" : "Expired"}
                  </span>
                  <span>Signed in {formatShort(x.createdAt)}</span>
                  <span className="muted">last seen {formatShort(x.lastSeenAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">Never signed in to the dashboard.</p>
          )}
        </section>

        <section className="g-card card-col" aria-labelledby="linked-title">
          <h2 className="card-title" id="linked-title">
            Linked accounts and votes
          </h2>
          {person.linked.length ? (
            <ul className="staff-list">
              {person.linked.map((l) => (
                <li key={`${l.provider}:${l.displayName}`}>
                  <span className="mono">{l.provider}</span>
                  <span>{l.displayName}</span>
                  {l.verified ? <span className="g-badge g-badge--go">Verified</span> : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">No linked game accounts.</p>
          )}
          {person.votes.length ? (
            <ul className="staff-list">
              {person.votes.map((v) => (
                <li key={`${v.site}:${v.votedAt.toISOString()}`}>
                  <span>{formatShort(v.votedAt)}</span>
                  <span className="mono">{v.site}</span>
                  <span className="muted">
                    {v.rewardGuildId
                      ? `paid in ${v.rewardGuildId}: ${v.rewardAmount ?? 0} coins, ${v.rewardSupplies ?? 0} supplies`
                      : "not paid yet"}
                  </span>
                </li>
              ))}
            </ul>
          ) : null}
          {person.voter ? (
            <p className="g-help">
              Vote reminders {person.voter.remind ? "on" : "off"}
              {person.voter.guildId ? ` · last /vote in ${person.voter.guildId}` : ""}
            </p>
          ) : null}
        </section>
      </div>

      {agencies.length ? (
        <section className="g-card card-col" aria-labelledby="agency-title">
          <h2 className="card-title" id="agency-title">
            Agency plans
          </h2>
          <ul className="staff-list">
            {agencies.map((a) => (
              <li key={a.id}>
                <span>
                  {a.servers.length} of {a.seats} seats used
                </span>
                <span className={`g-badge${a.source === "comp" ? "" : " g-badge--go"}`}>
                  {a.source === "comp" ? "Given free" : "Paid"}
                </span>
                {a.servers.map((g) => (
                  <a key={g.guildId} href={`/staff/servers/${g.guildId}`}>
                    {g.name}
                  </a>
                ))}
                {a.note ? <span className="muted">{a.note}</span> : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="g-card table-wrap" aria-labelledby="errors-title">
        <div className="table-card__head">
          <h2 className="card-title" id="errors-title">
            Their errors, last 30 days
          </h2>
          <a className="g-btn g-btn--ghost g-btn--sm" href={`/staff/errors?user=${userId}&days=30`}>
            All, grouped
          </a>
        </div>
        {errors.length ? (
          <table className="g-table">
            <tbody>
              {errors.map((e) => (
                <tr key={e.id}>
                  <td title={formatTime(e.createdAt)}>{formatShort(e.createdAt)}</td>
                  <td>
                    <a className="mono" href={`/staff/errors/${encodeURIComponent(e.code)}`}>
                      {e.code}
                    </a>
                  </td>
                  <td className="mono">
                    {e.guildId ? <a href={`/staff/servers/${e.guildId}`}>{e.guildId}</a> : ""}
                  </td>
                  <td>{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">None.</p>
        )}
      </section>

      <StaffNotes kind="user" id={userId} notes={notes} />

      <section className="g-card card-col" id="erase" aria-labelledby="erase-title">
        <h2 className="card-title" id="erase-title">
          Their data
        </h2>
        <p className="g-help">
          When someone asks support for their data, or to delete it: the same file and the same
          erase as Download your data and Erase your data on their Account page. Records servers
          keep about them (cases, tickets, logs) belong to those servers.
        </p>
        <p>
          <a className="g-btn g-btn--secondary" href={`/staff/users/${userId}/export`}>
            Download their data
          </a>
        </p>
        <form action={staffEraseUserAction} className="filter-row">
          <input type="hidden" name="id" value={userId} />
          <label className="g-field staff-grow" htmlFor="erase-reason">
            <span>Why (kept in the audit)</span>
            <input className="g-input" id="erase-reason" name="reason" maxLength={300} required />
          </label>
          <label className="g-field" htmlFor="erase-confirm">
            <span>Type their ID again</span>
            <input
              className="g-input mono"
              id="erase-confirm"
              name="confirm"
              inputMode="numeric"
              maxLength={20}
              required
            />
          </label>
          <button type="submit" className="g-btn g-btn--secondary">
            Erase their data
          </button>
        </form>
      </section>

      <section className="g-card card-col" id="block" aria-labelledby="block-title">
        <h2 className="card-title" id="block-title">
          Block this person
        </h2>
        <p className="g-help">
          Garrison then answers them only with "You can't use Garrison." Undo it from Controls.
        </p>
        <form action={staffBlockAction} className="filter-row">
          <input type="hidden" name="op" value="block" />
          <input type="hidden" name="kind" value="user" />
          <input type="hidden" name="id" value={userId} />
          <label className="g-field staff-grow" htmlFor="block-reason">
            <span>Why (kept in the audit)</span>
            <input className="g-input" id="block-reason" name="reason" maxLength={300} required />
          </label>
          <label className="g-field" htmlFor="block-confirm">
            <span>Type their ID again</span>
            <input
              className="g-input mono"
              id="block-confirm"
              name="confirm"
              inputMode="numeric"
              maxLength={20}
              required
            />
          </label>
          <button type="submit" className="g-btn g-btn--secondary">
            Block
          </button>
        </form>
      </section>

      <section className="g-card card-col" aria-labelledby="audit-title">
        <h2 className="card-title" id="audit-title">
          What staff did about this person
        </h2>
        {audit.length ? (
          <ul className="staff-list">
            {audit.map((a) => (
              <li key={a.id}>
                <span>{formatShort(a.createdAt)}</span>
                <span>{a.staffName}</span>
                <span className="mono">{a.action}</span>
                {a.detail ? <span className="muted">{a.detail}</span> : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing yet.</p>
        )}
      </section>
    </StaffShell>
  );
}
