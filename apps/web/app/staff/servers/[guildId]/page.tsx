import {
  aiAllowance,
  entitlements,
  FEATURES,
  getHealthSnapshot,
  getPlanDetails,
  getStaffServer,
  listBackups,
  listDashboardActions,
  listErrors,
  listSettingsChanges,
  listStaffAudit,
  listStaffNotes,
  listSupplyGrants,
} from "@garrison/db";
import type { Metadata } from "next";
import { formatShort, formatTime } from "@/components/format";
import { StaffNotes } from "@/components/StaffNotes";
import { StaffSearch } from "@/components/StaffSearch";
import { StaffShell } from "@/components/StaffShell";
import { botPermissions, botTopPosition, guildCounts } from "@/lib/discord";
import { moduleStates } from "@/lib/module-states";
import { isSnowflake } from "@/lib/security";
import { auditView, missingPermissions, requireStaff } from "@/lib/staff";
import { staffLeaveAction } from "../../controls/actions";
import { staffEraseGuildAction } from "../../support-actions";
import {
  staffCancelRequestAction,
  staffGiveSuppliesAction,
  staffRetryRequestAction,
  staffRunHealthAction,
  staffUndoSettingAction,
} from "./actions";

export const metadata: Metadata = { title: "Server · Staff" };

const DONE: Record<string, { text: string; ok: boolean }> = {
  health: { text: "Asked Garrison for a health check. Reload in a few seconds.", ok: true },
  busy: { text: "This server has too many requests waiting. Try again in a minute.", ok: false },
  undone: { text: "Undone. The server's settings are back as they were.", ok: true },
  undo_conflict: {
    text: "Not undone: someone changed those settings since, and undoing would overwrite them.",
    ok: false,
  },
  undo_already_undone: { text: "That change was already undone.", ok: false },
  undo_is_undo: { text: "That was itself an undo. Change it on the server's page.", ok: false },
  undo_not_found: { text: "That change is gone.", ok: false },
  undo_forbidden: { text: "That change can't be undone.", ok: false },
  retried: { text: "Sent again, as its requester sent it.", ok: true },
  not_retried: { text: "Only a failed request can be sent again.", ok: false },
  cancelled: { text: "Cancelled.", ok: true },
  not_cancelled: { text: "It had already finished.", ok: false },
  supplies: { text: "Gave the supplies. They last 30 days.", ok: true },
  supplies_bad: { text: "Give 1 to 1,000 supplies, and say why.", ok: false },
  leaving: { text: "Asked Garrison to leave. It does within seconds.", ok: true },
  leave_confirm: { text: "Type the server's name exactly to make Garrison leave.", ok: false },
  noted: { text: "Note added.", ok: true },
  note_empty: { text: "Write the note first.", ok: false },
  erased: { text: "Erased. Payment and AI cost records are kept for the accounts.", ok: true },
  erase_confirm: { text: "Type the server's name exactly to erase its data.", ok: false },
  erase_present: { text: "Garrison is still in that server: make it leave first.", ok: false },
  erase_paid: {
    text: "That server pays through Stripe. Cancel the subscription first.",
    ok: false,
  },
  erase_failed: { text: "Couldn't erase it. The error log has the reason.", ok: false },
};

/** A plan limit as a short word: Yes / No, or the number. */
const limit = (v: boolean | number) => (typeof v === "boolean" ? (v ? "Yes" : "No") : String(v));

/** A value from a settings change, short enough for a table cell. */
function shown(value: unknown) {
  const text = typeof value === "string" ? value : JSON.stringify(value ?? null);
  return text.length > 80 ? `${text.slice(0, 79)}…` : text;
}

const STATUS_TONE: Record<string, string> = {
  done: "g-badge--go",
  failed: "g-badge--alert",
  pending: "g-badge--caution",
  running: "g-badge--intel",
};

/** Staff: everything about one server that support needs, on one page (docs/ROADMAP.md S2). */
export default async function StaffServerPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const here = `/staff/servers/${guildId}`;
  const { session, db } = await requireStaff(here);
  const { done } = await searchParams;
  const server = isSnowflake(guildId) ? await getStaffServer(db, guildId) : null;
  auditView(session, "guild", isSnowflake(guildId) ? guildId : null);

  if (!server)
    return (
      <StaffShell
        username={session.username}
        current="/staff"
        back={here}
        title="Server not found"
        intro="Garrison has never been in a server with this ID."
      >
        <StaffSearch />
      </StaffShell>
    );

  const present = !server.leftAt;
  const since7 = new Date(Date.now() - 7 * 86_400_000);
  const [plan, health, changes, requests, errors, backups, ai, grants, audit, notes, live] =
    await Promise.all([
      getPlanDetails(db, guildId),
      getHealthSnapshot(db, guildId),
      listSettingsChanges(db, guildId, 25),
      listDashboardActions(db, guildId, 25),
      listErrors(db, { since: since7, guildId }, 25),
      listBackups(db, guildId),
      // As the server sees it; the person asking is staff, so per-person Free limits don't apply.
      aiAllowance(db, guildId, session.userId).catch(() => null),
      listSupplyGrants(db, guildId, 15),
      listStaffAudit(db, { targetKind: "guild", targetId: guildId, writesOnly: true }, 15),
      listStaffNotes(db, "guild", guildId),
      // Asked of Discord now, not the last saved check. Unknown when Discord doesn't answer.
      present
        ? Promise.all([
            botPermissions(guildId),
            botTopPosition(guildId),
            guildCounts(guildId).catch(() => null),
            moduleStates(guildId).catch(() => []),
          ])
        : Promise.resolve(null),
    ]);
  const [perms, topRole, counts, modules] = live ?? [null, null, null, []];
  const missing = perms === null ? null : missingPermissions(perms);
  const checks = [
    ...((health?.checks as { status: string; text: string; title?: string }[]) ?? []),
  ].sort((a, b) => (a.status === "ok" ? 1 : 0) - (b.status === "ok" ? 1 : 0));
  const note = done ? DONE[done] : undefined;
  const allowed = entitlements(plan.plan);
  const undone = new Set(changes.map((c) => c.revertsChangeId).filter(Boolean));

  return (
    <StaffShell
      username={session.username}
      current="/staff"
      back={here}
      title={server.name}
      intro={
        <>
          <span className="mono">{server.id}</span> · Garrison joined {formatTime(server.joinedAt)}
          {server.leftAt ? ` · left ${formatTime(server.leftAt)}` : ""}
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
          <dt>Garrison</dt>
          <dd className="staff-counts__text">
            {!present ? "Left" : perms === null ? "No answer" : "In the server"}
          </dd>
        </div>
        <div>
          <dt>Plan</dt>
          <dd className="staff-counts__text">
            {plan.plan === "pro"
              ? plan.source === "comp"
                ? "Pro · free"
                : plan.source === "bundle"
                  ? "Pro · Agency"
                  : "Pro · paid"
              : "Free"}
          </dd>
        </div>
        <div>
          <dt>Members</dt>
          <dd>{counts?.members ?? "—"}</dd>
        </div>
        <div>
          <dt>Health problems</dt>
          <dd>{health ? health.problems : "—"}</dd>
        </div>
        <div>
          <dt>Errors · 7 days</dt>
          <dd>{errors.length >= 25 ? "25+" : errors.length}</dd>
        </div>
      </dl>

      <div className="staff-grid">
        <section className="g-card card-col" id="discord" aria-labelledby="discord-title">
          <h2 className="card-title" id="discord-title">
            Discord, right now
          </h2>
          {!present ? (
            <p className="muted">Garrison isn't in this server, so Discord can't be asked.</p>
          ) : perms === null ? (
            <p className="muted">
              Discord didn't answer. Garrison may have been removed without the bot noticing, or
              Discord is rate limiting: try again in a minute.
            </p>
          ) : (
            <dl className="staff-kv">
              <div>
                <dt>Missing permissions</dt>
                <dd>{missing?.length ? missing.join(", ") : "None: it has all it asks for"}</dd>
              </div>
              <div>
                <dt>Garrison's highest role</dt>
                <dd>
                  {topRole === null
                    ? "—"
                    : `Position ${topRole}: it can only give roles below this`}
                </dd>
              </div>
            </dl>
          )}
        </section>

        <section className="g-card card-col" id="plan" aria-labelledby="plan-title">
          <h2 className="card-title" id="plan-title">
            Plan
          </h2>
          <dl className="staff-kv">
            <div>
              <dt>Plan</dt>
              <dd>{plan.plan === "pro" ? "Pro" : "Free"}</dd>
            </div>
            <div>
              <dt>Where from</dt>
              <dd>
                {plan.source === "stripe"
                  ? `Paid${plan.paidBy ? ` by ${plan.paidBy}` : ""}`
                  : plan.source === "comp"
                    ? `Given free${plan.grantedBy ? ` by ${plan.grantedBy}` : ""}`
                    : plan.source === "bundle"
                      ? "An Agency seat"
                      : "—"}
              </dd>
            </div>
            <div>
              <dt>Renews</dt>
              <dd>
                {plan.currentPeriodEnd
                  ? `${plan.cancelAtPeriodEnd ? "Ends" : "Renews"} ${formatShort(plan.currentPeriodEnd)}`
                  : "—"}
              </dd>
            </div>
            {plan.note ? (
              <div>
                <dt>Note</dt>
                <dd>{plan.note}</dd>
              </div>
            ) : null}
            {plan.stripeCustomerId ? (
              <div>
                <dt>Stripe customer</dt>
                <dd>
                  <a
                    className="mono"
                    href={`https://dashboard.stripe.com/customers/${plan.stripeCustomerId}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    {plan.stripeCustomerId}
                  </a>
                </dd>
              </div>
            ) : null}
          </dl>
        </section>
      </div>

      <section className="g-card card-col" id="ai" aria-labelledby="ai-title">
        <h2 className="card-title" id="ai-title">
          AI assistant
        </h2>
        {ai ? (
          <dl className="staff-kv">
            <div>
              <dt>Tier</dt>
              <dd>{ai.tier}</dd>
            </div>
            <div>
              <dt>Monthly pool left</dt>
              <dd>
                {ai.poolLeft} of {ai.pool}
                {ai.shared ? " (shared by an Agency plan)" : ""}
              </dd>
            </div>
            <div>
              <dt>Packs and gifts left</dt>
              <dd>{ai.packLeft}</dd>
            </div>
            <div>
              <dt>Pool renews</dt>
              <dd>{formatShort(ai.resetsAt)}</dd>
            </div>
          </dl>
        ) : (
          <p className="muted">Couldn't read the AI assistant's allowance.</p>
        )}
        {grants.length ? (
          <ul className="staff-list">
            {grants.map((g) => (
              <li key={g.id}>
                <span>{formatShort(g.createdAt)}</span>
                <span className="mono">{g.pack}</span>
                <span>
                  {g.used} of {g.supplies} used
                </span>
                <span className="muted">
                  {g.amountCents ? `$${(g.amountCents / 100).toFixed(2)}` : "free"}
                  {g.boughtBy ? ` · ${g.boughtBy}` : ""} · until {formatShort(g.expiresAt)}
                  {g.revokedAt ? " · refunded" : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
        <form action={staffGiveSuppliesAction} className="filter-row">
          <input type="hidden" name="guildId" value={guildId} />
          <label className="g-field" htmlFor="amount">
            <span>Give supplies</span>
            <input
              className="g-input"
              id="amount"
              name="amount"
              type="number"
              min={1}
              max={1000}
              defaultValue={30}
              required
            />
          </label>
          <label className="g-field staff-grow" htmlFor="why">
            <span>Why (kept in the audit)</span>
            <input
              className="g-input"
              id="why"
              name="why"
              maxLength={300}
              placeholder="A bug used up their supplies on Dec 2"
              required
            />
          </label>
          <button type="submit" className="g-btn g-btn--secondary">
            Give, for 30 days
          </button>
        </form>
      </section>

      <details className="g-card card-col" id="limits">
        <summary className="card-title">What this plan allows</summary>
        <p className="g-help">
          For "why can't they use X?": every limit on Free and Pro, and what this server has now.
        </p>
        <div className="table-wrap">
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">Feature</th>
                <th scope="col">Free</th>
                <th scope="col">Pro</th>
                <th scope="col">This server</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(FEATURES).map(([key, f]) => (
                <tr key={key}>
                  <td>
                    {f.about}
                    <br />
                    <span className="g-help mono">{key}</span>
                  </td>
                  <td>{limit(f.free)}</td>
                  <td>{limit(f.pro)}</td>
                  <td>
                    <strong>{limit(allowed[key as keyof typeof allowed])}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      <section className="g-card card-col" id="health" aria-labelledby="health-title">
        <div className="table-card__head">
          <h2 className="card-title" id="health-title">
            Health check{" "}
            <span className="muted">
              {health ? `· ${formatTime(health.computedAt)}` : "· never run"}
            </span>
          </h2>
          {present ? (
            <form action={staffRunHealthAction}>
              <input type="hidden" name="guildId" value={guildId} />
              <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                Run it again
              </button>
            </form>
          ) : null}
        </div>
        {checks.length ? (
          <ul className="staff-list">
            {checks.map((c) => (
              <li key={`${c.status}:${c.title ?? ""}:${c.text}`}>
                <span
                  className={`g-badge ${c.status === "ok" ? "g-badge--go" : c.status === "warn" ? "g-badge--caution" : "g-badge--alert"}`}
                >
                  {c.status === "ok" ? "OK" : c.status === "warn" ? "Look" : "Fix"}
                </span>
                <span>
                  {c.title ? <strong>{c.title}: </strong> : null}
                  {c.text}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">No health check saved yet.</p>
        )}
      </section>

      {modules.length ? (
        <section className="g-card card-col" id="modules" aria-labelledby="modules-title">
          <h2 className="card-title" id="modules-title">
            Modules
          </h2>
          <ul className="staff-chips">
            {modules.map((m) => (
              <li
                key={m.name}
                className={`g-badge ${m.state === "on" ? "g-badge--go" : m.state === "blocked" ? "g-badge--alert" : "g-badge--off"}`}
                title={m.state === "blocked" ? m.reason : undefined}
              >
                {m.name}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="g-card table-wrap" id="errors" aria-labelledby="errors-title">
        <div className="table-card__head">
          <h2 className="card-title" id="errors-title">
            Errors, last 7 days
          </h2>
          <a
            className="g-btn g-btn--ghost g-btn--sm"
            href={`/staff/errors?server=${guildId}&days=30`}
          >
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
                  <td className="mono">{e.context ?? ""}</td>
                  <td>{e.message}</td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">None.</p>
        )}
      </section>

      <section className="g-card table-wrap" id="requests" aria-labelledby="requests-title">
        <div className="table-card__head">
          <h2 className="card-title" id="requests-title">
            Dashboard requests
          </h2>
          <span className="muted">What the dashboard asked the bot to do, newest first</span>
        </div>
        {requests.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">What</th>
                <th scope="col">Who</th>
                <th scope="col">Outcome</th>
                <th scope="col">
                  <span className="sr-only">Fix</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {requests.map((r) => (
                <tr key={r.id}>
                  <td title={formatTime(r.createdAt)}>{formatShort(r.createdAt)}</td>
                  <td className="mono">{r.kind}</td>
                  <td>{r.requestedByName}</td>
                  <td>
                    <span className={`g-badge ${STATUS_TONE[r.status] ?? ""}`}>{r.status}</span>{" "}
                    {r.message ?? ""}
                  </td>
                  <td>
                    {r.status === "failed" && !r.kind.startsWith("staff_") ? (
                      <form action={staffRetryRequestAction}>
                        <input type="hidden" name="guildId" value={guildId} />
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                          Send again
                        </button>
                      </form>
                    ) : r.status === "pending" || r.status === "running" ? (
                      <form action={staffCancelRequestAction}>
                        <input type="hidden" name="guildId" value={guildId} />
                        <input type="hidden" name="id" value={r.id} />
                        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                          Cancel
                        </button>
                      </form>
                    ) : null}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">None in the last 30 days.</p>
        )}
      </section>

      <section className="g-card table-wrap" id="changes" aria-labelledby="changes-title">
        <div className="table-card__head">
          <h2 className="card-title" id="changes-title">
            Settings changes
          </h2>
          <span className="muted">Undo only works while nobody changed those fields since</span>
        </div>
        {changes.length ? (
          <table className="g-table">
            <thead>
              <tr>
                <th scope="col">When</th>
                <th scope="col">Area</th>
                <th scope="col">Who</th>
                <th scope="col">What changed</th>
                <th scope="col">
                  <span className="sr-only">Undo</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {changes.map((c) => (
                <tr key={c.id}>
                  <td title={formatTime(c.createdAt)}>{formatShort(c.createdAt)}</td>
                  <td className="mono">{c.module}</td>
                  <td>
                    {c.username}
                    {c.revertsChangeId ? <span className="muted"> · undo</span> : null}
                  </td>
                  <td>
                    <ul className="staff-diff">
                      {Object.entries(c.changes).map(([field, d]) => (
                        <li key={field}>
                          <span className="mono">{field}</span>: {shown(d.from)} → {shown(d.to)}
                        </li>
                      ))}
                    </ul>
                  </td>
                  <td>
                    {c.revertsChangeId ? null : undone.has(c.id) ? (
                      <span className="muted">Undone</span>
                    ) : (
                      <form action={staffUndoSettingAction}>
                        <input type="hidden" name="guildId" value={guildId} />
                        <input type="hidden" name="id" value={c.id} />
                        <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                          Undo
                        </button>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ) : (
          <p className="muted staff-empty">No settings changed from the dashboard.</p>
        )}
      </section>

      <section className="g-card card-col" id="backups" aria-labelledby="backups-title">
        <h2 className="card-title" id="backups-title">
          Backups <span className="count">{backups.length}</span>
        </h2>
        <p className="g-help">
          Only the server owner can restore one (Gatehouse → Backups on their dashboard): a restore
          recreates roles and channels, so it stays their call, not staff's.
        </p>
        {backups.length ? (
          <ul className="staff-list">
            {backups.slice(0, 10).map((b) => (
              <li key={b.id}>
                <span>{formatShort(b.createdAt)}</span>
                <span className="muted">
                  {b.kind} · {b.roleCount} roles · {b.channelCount} channels
                  {b.createdByName ? ` · by ${b.createdByName}` : ""}
                  {b.restoredAt ? ` · restored ${formatShort(b.restoredAt)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <section className="g-card card-col" id="leave" aria-labelledby="leave-title">
        <h2 className="card-title" id="leave-title">
          Controls for this server
        </h2>
        <p className="g-help">
          <a href={`/staff/controls?server=${guildId}#switches`}>Pause a part of Garrison here</a>{" "}
          (a kill switch for this server only), or block it from Controls so Garrison leaves and
          won't stay if added back.
        </p>
        {present ? (
          <form action={staffLeaveAction} className="filter-row">
            <input type="hidden" name="guildId" value={guildId} />
            <label className="g-field staff-grow" htmlFor="leave-reason">
              <span>Why Garrison should leave (kept in the audit)</span>
              <input className="g-input" id="leave-reason" name="reason" maxLength={300} />
            </label>
            <label className="g-field staff-grow" htmlFor="leave-confirm">
              <span>Type the server's name: {server.name}</span>
              <input
                className="g-input"
                id="leave-confirm"
                name="confirm"
                maxLength={100}
                autoComplete="off"
                required
              />
            </label>
            <button type="submit" className="g-btn g-btn--secondary">
              Leave this server
            </button>
          </form>
        ) : (
          <form action={staffEraseGuildAction} className="filter-row" id="erase">
            <input type="hidden" name="guildId" value={guildId} />
            <label className="g-field staff-grow" htmlFor="erase-reason">
              <span>
                Erase this server's data (the owner asked; kept: payment and AI cost records)
              </span>
              <input className="g-input" id="erase-reason" name="reason" maxLength={300} required />
            </label>
            <label className="g-field staff-grow" htmlFor="erase-confirm">
              <span>Type the server's name: {server.name}</span>
              <input
                className="g-input"
                id="erase-confirm"
                name="confirm"
                maxLength={100}
                autoComplete="off"
                required
              />
            </label>
            <button type="submit" className="g-btn g-btn--secondary">
              Erase its data
            </button>
          </form>
        )}
      </section>

      <StaffNotes kind="guild" id={guildId} notes={notes} />

      <section className="g-card card-col" id="audit" aria-labelledby="audit-title">
        <h2 className="card-title" id="audit-title">
          What staff did here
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
