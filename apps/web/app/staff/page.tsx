import {
  funnelSummary,
  listAllAgencyPlans,
  listServerPlans,
  REFERRAL_MATCH_MINUTES,
  referralSummary,
  topAiSpenders,
  utcMonthStart,
} from "@garrison/db";
import type { Metadata } from "next";
import { StaffSearch } from "@/components/StaffSearch";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";
import { staffAgencyAction, staffCompAction } from "./actions";

export const metadata: Metadata = { title: "Staff" };

const DONE: Record<string, string> = {
  comp: "Gave that server Pro for free.",
  free: "Put that server back on Free.",
  paid: "That server has Pro another way (paid or an Agency seat), so nothing changed.",
  agency: "Saved that Agency plan.",
  agency_removed: "Removed that Agency plan. Its servers are on Free.",
  agency_bad: "Use a Discord user ID and 1 to 25 seats.",
};

/** How far back the marketing-links table looks. */
const REFERRAL_DAYS = 30;
const FUNNEL_WINDOWS = [7, 30, 90] as const;

/** Garrison staff only (platform_staff): every server's plan, and free Pro for any of them. */
export default async function StaffPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff");
  auditView(session, "page", "overview");
  const params = await searchParams;
  const funnelDays = FUNNEL_WINDOWS.find((d) => d === Number(params.funnel)) ?? 30;
  const [servers, agencies, spenders, referrals, funnel, { done }] = await Promise.all([
    listServerPlans(db),
    listAllAgencyPlans(db),
    topAiSpenders(db, utcMonthStart()),
    // Null until migration 0113 is applied: the rest of the page still loads.
    referralSummary(db, new Date(Date.now() - REFERRAL_DAYS * 86_400_000)).catch(() => null),
    // Null until migration 0119 is applied.
    funnelSummary(db, new Date(Date.now() - funnelDays * 86_400_000)).catch(() => null),
    Promise.resolve(params),
  ]);
  const pro = servers.filter((s) => s.plan === "pro");
  const paid = pro.filter((s) => s.source === "stripe").length;

  return (
    <StaffShell
      username={session.username}
      current="/staff"
      back="/staff"
      title="Staff"
      intro="Every server Garrison is in, and who has which plan. Paid plans can't be changed here; free ones can."
    >
      <StaffSearch />
      <dl className="staff-counts">
        <div>
          <dt>Servers</dt>
          <dd>{servers.length}</dd>
        </div>
        <div>
          <dt>Paying for Pro</dt>
          <dd>{paid}</dd>
        </div>
        <div>
          <dt>Agency seats</dt>
          <dd>{pro.filter((s) => s.source === "bundle").length}</dd>
        </div>
        <div>
          <dt>Free Pro</dt>
          <dd>{pro.filter((s) => s.source === "comp").length}</dd>
        </div>
        <div>
          <dt>Agency plans</dt>
          <dd>{agencies.length}</dd>
        </div>
      </dl>
      {done && DONE[done] ? (
        <div
          className={`notice${done === "paid" || done === "agency_bad" ? "" : " notice--ok"}`}
          role="status"
        >
          {DONE[done]}
        </div>
      ) : null}

      <section className="g-card table-wrap" aria-labelledby="spend-title">
        <div className="table-card__head">
          <h2 className="card-title" id="spend-title">
            AI assistant spend this month
          </h2>
          <span className="muted">
            ${spenders.reduce((n, x) => n + x.dollars, 0).toFixed(2)} across the top{" "}
            {spenders.length}
          </span>
        </div>
        {spenders.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Server</th>
                <th scope="col">Spend</th>
                <th scope="col">Calls</th>
                <th scope="col">Supplies</th>
              </tr>
            </thead>
            <tbody>
              {spenders.map((x) => (
                <tr key={x.guildId}>
                  <td>
                    <a href={`/staff/servers/${x.guildId}`}>{x.name}</a>
                  </td>
                  <td>${x.dollars.toFixed(2)}</td>
                  <td>{x.calls}</td>
                  <td>{x.supplies}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">No AI use yet this month.</p>
        )}
      </section>

      <section className="g-card table-wrap" aria-labelledby="funnel-title">
        <div className="table-card__head">
          <h2 className="card-title" id="funnel-title">
            Conversion funnel
          </h2>
          <span className="muted">
            First time each server reaches a step · last {funnelDays} days
          </span>
        </div>
        <p className="g-help staff-funnel__windows">
          {FUNNEL_WINDOWS.map((d) => (
            <a
              key={d}
              href={d === 30 ? "/staff" : `/staff?funnel=${d}`}
              className={d === funnelDays ? "staff-funnel__on" : undefined}
            >
              {d} days
            </a>
          ))}
        </p>
        {funnel === null ? (
          <p className="muted staff-empty">
            Couldn't read the funnel. The funnel_events table (migration 0119) may not be set up
            yet.
          </p>
        ) : (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Step</th>
                <th scope="col">Servers</th>
                <th scope="col">From previous</th>
              </tr>
            </thead>
            <tbody>
              {funnel.steps.map((s) => (
                <tr key={s.kind}>
                  <td>{s.label}</td>
                  <td>{s.count}</td>
                  <td>{s.conversion === null ? "—" : `${Math.round(s.conversion * 100)}%`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      <section className="g-card table-wrap" aria-labelledby="refs-title">
        <div className="table-card__head">
          <h2 className="card-title" id="refs-title">
            Where new servers come from
          </h2>
          <span className="muted">
            Last {REFERRAL_DAYS} days · a server counts for the Add to Discord click up to{" "}
            {REFERRAL_MATCH_MINUTES} minutes before it joined
          </span>
        </div>
        {referrals === null ? (
          <p className="muted staff-empty">
            Couldn't read the marketing links. The referral_events table (migration 0113) may not be
            set up yet.
          </p>
        ) : referrals.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Link</th>
                <th scope="col">Visits</th>
                <th scope="col">Add clicks</th>
                <th scope="col">Servers</th>
              </tr>
            </thead>
            <tbody>
              {referrals.map((r) => (
                <tr key={r.ref}>
                  <td className="mono">
                    {r.ref === "direct" ? "direct (no ?ref=)" : `?ref=${r.ref}`}
                  </td>
                  <td>{r.ref === "direct" ? "" : r.visits}</td>
                  <td>{r.adds}</td>
                  <td>{r.servers}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">
            No visits or Add to Discord clicks yet. Share links like garrisonbot.com/?ref=tiktok to
            count them.
          </p>
        )}
      </section>

      <section className="g-card table-wrap" aria-label="Servers and plans">
        <table className="g-table">
          <thead>
            <tr>
              <th scope="col">Server</th>
              <th scope="col">Plan</th>
              <th scope="col">Note</th>
              <th scope="col">
                <span className="sr-only">Change</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {servers.map((s) => (
              <tr key={s.guildId} id={`g-${s.guildId}`}>
                <td>
                  <a href={`/staff/servers/${s.guildId}`}>{s.name}</a>
                  <br />
                  <span className="g-help mono">{s.guildId}</span>
                </td>
                <td>
                  {s.plan === "pro" ? (
                    <span className="g-badge g-badge--go">
                      {s.source === "comp"
                        ? "Pro · free"
                        : s.source === "bundle"
                          ? "Pro · Agency seat"
                          : "Pro · paid"}
                    </span>
                  ) : (
                    <span className="g-badge">Free</span>
                  )}
                </td>
                <td>{s.note ?? ""}</td>
                <td>
                  {s.plan === "pro" && s.source !== "comp" ? null : (
                    <form action={staffCompAction}>
                      <input type="hidden" name="guildId" value={s.guildId} />
                      {s.plan === "pro" ? (
                        <button type="submit" className="g-btn g-btn--secondary">
                          Put back on Free
                        </button>
                      ) : (
                        <>
                          <input type="hidden" name="comp" value="on" />
                          <button type="submit" className="g-btn g-btn--secondary">
                            Give Pro free
                          </button>
                        </>
                      )}
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <section className="g-card card-col" id="agency" aria-labelledby="agency-title">
        <h2 className="card-title" id="agency-title">
          Agency plans <span className="count">{agencies.length}</span>
        </h2>
        <p className="g-help">
          Pro on up to N servers for one person. They fill seats from each server's Plan page.
          Giving the same person a plan again changes its seats; shrinking it frees the newest seats
          first.
        </p>
        {agencies.length ? (
          <ul className="seats-list">
            {agencies.map((a) => (
              <li key={a.id}>
                <span className="seats-list__who">
                  <span className="g-label">Owner</span>
                  <span className="mono">{a.ownerId}</span>
                </span>
                <span>
                  {a.used} of {a.seats} seats used
                  {a.note ? <span className="muted"> · {a.note}</span> : null}
                </span>
                <span className={`g-badge${a.source === "comp" ? "" : " g-badge--go"}`}>
                  {a.source === "comp" ? "Given free" : "Paid"}
                </span>
                {a.source === "comp" ? (
                  <form action={staffAgencyAction}>
                    <input type="hidden" name="op" value="remove" />
                    <input type="hidden" name="bundleId" value={a.id} />
                    <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                      Remove
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        ) : null}
        <h3 className="card-title staff-sub">Give an Agency plan</h3>
        <form action={staffAgencyAction} className="filter-row">
          <label className="g-field" htmlFor="ownerId">
            <span>Their Discord user ID</span>
            <input
              className="g-input"
              id="ownerId"
              name="ownerId"
              inputMode="numeric"
              maxLength={20}
              required
            />
          </label>
          <label className="g-field" htmlFor="seats">
            <span>Seats</span>
            <input
              className="g-input"
              id="seats"
              name="seats"
              type="number"
              min={1}
              max={25}
              defaultValue={15}
            />
          </label>
          <label className="g-field" htmlFor="agency-note">
            <span>Why (optional)</span>
            <input className="g-input" id="agency-note" name="note" maxLength={200} />
          </label>
          <button type="submit" className="g-btn g-btn--primary">
            Give plan
          </button>
        </form>
      </section>
    </StaffShell>
  );
}
