import {
  errorsPerHour,
  getBotStatus,
  getLatency,
  listJobRuns,
  listReleases,
  listWebhookHealth,
  requestQueue,
  uptimeSummary,
} from "@garrison/db";
import type { Metadata } from "next";
import { formatShort, formatTime } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";

export const metadata: Metadata = { title: "System · Staff" };

const ONLINE_WITHIN_MS = 3 * 60_000;
const WEBHOOKS = [
  { source: "stripe", label: "Stripe (payments)" },
  { source: "twitch", label: "Twitch (subscriber roles)" },
  { source: "topgg", label: "Top.gg (votes)" },
  { source: "dbl", label: "discordbotlist.com (votes)" },
] as const;

/** "3 min", "2 h", "4 d": how long ago, for a narrow cell. */
function ago(date: Date | null, now: number) {
  if (!date) return "never";
  const s = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (s < 90) return `${s} s ago`;
  if (s < 5400) return `${Math.round(s / 60)} min ago`;
  if (s < 172_800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

const every = (ms: number) =>
  ms >= 3_600_000 ? `${ms / 3_600_000} h` : ms >= 60_000 ? `${ms / 60_000} min` : `${ms / 1000} s`;

/** Staff: is everything running? Heartbeat, jobs, webhooks, queue, errors and versions (S4). */
export default async function StaffSystemPage() {
  const { session, db } = await requireStaff("/staff/system");
  auditView(session, "page", "system");
  const now = Date.now();
  const [{ status, uptime }, latency, queue, jobs, hooks, hours, releases] = await Promise.all([
    getBotStatus(db, 30),
    getLatency(db, "", 24),
    requestQueue(db),
    listJobRuns(db),
    listWebhookHealth(db),
    errorsPerHour(db, 48),
    listReleases(db, 12),
  ]);
  const online = Boolean(status && now - status.lastBeatAt.getTime() < ONLINE_WITHIN_MS);
  const { uptimePct } = uptimeSummary(uptime);
  const trouble = jobs.filter((j) => j.overdue || j.failing).length;
  const peak = Math.max(1, ...hours.map((h) => h.errors + h.warnings));
  const byHook = new Map(hooks.map((h) => [h.source, h]));
  const releaseHours = new Set(
    releases.map((r) => new Date(r.firstSeenAt).toISOString().slice(0, 13)),
  );

  return (
    <StaffShell
      username={session.username}
      current="/staff/system"
      back="/staff/system"
      title="System"
      intro="Whether the bot is up and its background jobs, webhooks and request queue are keeping up."
    >
      <dl className="staff-counts">
        <div>
          <dt>Bot</dt>
          <dd className={`staff-counts__text ${online ? "tone-go" : "tone-alert"}`}>
            {online ? "Online" : "Not responding"}
          </dd>
        </div>
        <div>
          <dt>Last heartbeat</dt>
          <dd className="staff-counts__text">{status ? ago(status.lastBeatAt, now) : "never"}</dd>
        </div>
        <div>
          <dt>Running since</dt>
          <dd className="staff-counts__text">{status ? formatShort(status.startedAt) : "—"}</dd>
        </div>
        <div>
          <dt>Uptime · 30 d</dt>
          <dd>{uptimePct === null ? "—" : `${uptimePct.toFixed(2)}%`}</dd>
        </div>
        <div>
          <dt>Reply time p95 · 24 h</dt>
          <dd>{latency ? `${latency.p95Ms} ms` : "—"}</dd>
        </div>
        <div>
          <dt>Requests waiting</dt>
          <dd className={queue.waiting > 20 ? "tone-alert" : undefined}>{queue.waiting}</dd>
        </div>
        <div>
          <dt>Jobs in trouble</dt>
          <dd className={trouble ? "tone-alert" : undefined}>{trouble}</dd>
        </div>
      </dl>
      {queue.oldestAt && now - queue.oldestAt.getTime() > 60_000 ? (
        <div className="notice" role="status">
          The oldest dashboard request has waited {ago(queue.oldestAt, now).replace(" ago", "")}.
          The bot normally takes them within seconds.
        </div>
      ) : null}

      <section className="g-card card-col" aria-labelledby="hours-title">
        <div className="table-card__head">
          <h2 className="card-title" id="hours-title">
            Errors and warnings, last 48 hours
          </h2>
          <a className="g-btn g-btn--ghost g-btn--sm" href="/staff/errors?days=7">
            Open the error log
          </a>
        </div>
        {hours.length ? (
          <svg
            className="staff-bars"
            viewBox={`0 0 ${hours.length * 10} 120`}
            preserveAspectRatio="none"
            role="img"
            aria-label="Errors and warnings per hour"
          >
            {hours.map((h, i) => {
              const total = h.errors + h.warnings;
              const tall = Math.max(3, (total / peak) * 116);
              const red = total ? (h.errors / total) * tall : 0;
              const release = releaseHours.has(h.hour.toISOString().slice(0, 13));
              return (
                <g key={h.hour.toISOString()}>
                  <title>{`${formatShort(h.hour)}: ${h.errors} errors, ${h.warnings} warnings`}</title>
                  <rect
                    className={
                      release ? "staff-bars__warn staff-bars__release" : "staff-bars__warn"
                    }
                    x={i * 10 + 1}
                    y={120 - tall}
                    width={8}
                    height={tall}
                  />
                  <rect
                    className="staff-bars__err"
                    x={i * 10 + 1}
                    y={120 - red}
                    width={8}
                    height={red}
                  />
                </g>
              );
            })}
          </svg>
        ) : (
          <p className="muted">No errors or warnings in 48 hours.</p>
        )}
        <p className="g-help">
          Red: errors. Amber: warnings. Outlined: an hour a new version started.
        </p>
      </section>

      <section className="g-card table-wrap" aria-labelledby="jobs-title">
        <div className="table-card__head">
          <h2 className="card-title" id="jobs-title">
            Background jobs <span className="count">{jobs.length}</span>
          </h2>
          <span className="muted">Overdue: hasn't worked in three of its periods</span>
        </div>
        {jobs.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Job</th>
                <th scope="col">Every</th>
                <th scope="col">Last worked</th>
                <th scope="col">Took</th>
                <th scope="col">Runs · errors</th>
                <th scope="col">Last error</th>
              </tr>
            </thead>
            <tbody>
              {jobs.map((j) => (
                <tr key={j.name}>
                  <td>
                    {j.overdue ? (
                      <span className="g-badge g-badge--alert">Overdue</span>
                    ) : j.failing ? (
                      <span className="g-badge g-badge--caution">Failing</span>
                    ) : (
                      <span className="g-badge g-badge--go">OK</span>
                    )}{" "}
                    {j.name}
                  </td>
                  <td>{every(j.everyMs)}</td>
                  <td title={j.lastOkAt ? formatTime(j.lastOkAt) : undefined}>
                    {ago(j.lastOkAt, now)}
                  </td>
                  <td>{j.lastMs === null ? "—" : `${j.lastMs} ms`}</td>
                  <td>
                    {j.runs} · {j.errors}
                  </td>
                  <td>
                    {j.lastErrorAt ? (
                      <>
                        <span className="muted">{ago(j.lastErrorAt, now)}: </span>
                        {j.lastError}
                      </>
                    ) : (
                      ""
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">
            No job has reported yet. The bot writes them every half minute once it's running this
            version.
          </p>
        )}
      </section>

      <div className="staff-grid">
        <section className="g-card card-col" aria-labelledby="hooks-title">
          <h2 className="card-title" id="hooks-title">
            Webhooks
          </h2>
          <ul className="staff-list">
            {WEBHOOKS.map((w) => {
              const h = byHook.get(w.source);
              const bad = (h?.failsInRow ?? 0) > 0;
              return (
                <li key={w.source}>
                  <span
                    className={`g-badge ${!h ? "g-badge--off" : bad ? "g-badge--alert" : "g-badge--go"}`}
                  >
                    {!h ? "Nothing yet" : bad ? `${h.failsInRow} bad in a row` : "OK"}
                  </span>
                  <span>{w.label}</span>
                  {h ? (
                    <span className="muted">
                      good {ago(h.lastOkAt, now)} · bad {ago(h.lastFailAt, now)}
                      {h.lastFail ? ` (${h.lastFail})` : ""} · {h.oks} good, {h.fails} bad
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
          <p className="g-help">
            Bad includes refused signatures: a stranger probing the address counts too, so look at
            whether good ones still arrive.
          </p>
        </section>

        <section className="g-card card-col" aria-labelledby="releases-title">
          <h2 className="card-title" id="releases-title">
            Versions
          </h2>
          {releases.length ? (
            <ul className="staff-list">
              {releases.map((r) => (
                <li key={`${r.component}:${r.version}`}>
                  <span className="mono">{r.version}</span>
                  <span>{r.component === "bot" ? "Bot" : "Dashboard"}</span>
                  <span className="muted">first seen {formatTime(r.firstSeenAt)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="muted">
              None recorded. Deploys from GitHub set the version (the commit); local runs say "dev".
            </p>
          )}
        </section>
      </div>
    </StaffShell>
  );
}
