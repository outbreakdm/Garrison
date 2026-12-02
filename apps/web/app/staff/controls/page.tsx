import {
  getNotice,
  listBlocks,
  listSwitches,
  SWITCH_AREA_KEYS,
  SWITCH_AREAS,
  type SwitchAreaKey,
} from "@garrison/db";
import type { Metadata } from "next";
import { formatShort, formatTime } from "@/components/format";
import { StaffShell } from "@/components/StaffShell";
import { auditView, requireStaff } from "@/lib/staff";
import { staffBlockAction, staffNoticeAction, staffSwitchAction } from "./actions";

export const metadata: Metadata = { title: "Controls · Staff" };

const DONE: Record<string, { text: string; ok: boolean }> = {
  paused: { text: "Paused. The bot picks it up within half a minute.", ok: true },
  resumed: { text: "Resumed. The bot picks it up within half a minute.", ok: true },
  switch_bad: { text: "Pick an area, and a server ID or every server.", ok: false },
  switch_confirm: { text: 'To pause, say why and type "pause".', ok: false },
  notice_set: { text: "The banner is up on every page.", ok: true },
  notice_cleared: { text: "The banner is down.", ok: true },
  notice_bad: { text: "Write the banner's text.", ok: false },
  blocked: { text: "Blocked. The bot picks it up within half a minute.", ok: true },
  unblocked: { text: "Unblocked.", ok: true },
  block_bad: { text: "That isn't a Discord ID.", ok: false },
  block_confirm: { text: "To block, say why and type the ID again.", ok: false },
  block_staff: { text: "Garrison staff can't be blocked.", ok: false },
};

const areaLabel = (area: string) => SWITCH_AREAS[area as SwitchAreaKey]?.label ?? area;

/** Staff: pause parts of Garrison, put up a banner, block servers and people (S5). */
export default async function StaffControlsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { session, db } = await requireStaff("/staff/controls");
  auditView(session, "page", "controls");
  const q = await searchParams;
  const [switches, notice, blocks] = await Promise.all([
    listSwitches(db),
    getNotice(db),
    listBlocks(db),
  ]);
  const note = q.done ? DONE[q.done] : undefined;
  const prefill = q.server && /^\d{17,20}$/.test(q.server) ? q.server : "";

  return (
    <StaffShell
      username={session.username}
      current="/staff/controls"
      back="/staff/controls"
      title="Controls"
      intro="For when something's broken: pause a part of Garrison, tell everyone, or keep someone out. Every change goes to the audit."
    >
      {note ? (
        <div className={`notice${note.ok ? " notice--ok" : ""}`} role="status">
          {note.text}
        </div>
      ) : null}

      <section className="g-card card-col" id="switches" aria-labelledby="switches-title">
        <h2 className="card-title" id="switches-title">
          Paused <span className="count">{switches.length}</span>
        </h2>
        <p className="g-help">
          Members using a paused part get a short note that it's paused while the team fixes
          something; dashboard requests fail with the same note; its background jobs skip (only when
          paused for every server). Moderation and safety tools can't be paused.
        </p>
        {switches.length ? (
          <ul className="staff-list">
            {switches.map((s) => (
              <li key={`${s.area}:${s.guildId}`}>
                <span className="g-badge g-badge--caution">{areaLabel(s.area)}</span>
                <span>
                  {s.guildId ? (
                    <a href={`/staff/servers/${s.guildId}`} className="mono">
                      {s.guildId}
                    </a>
                  ) : (
                    <strong>Every server</strong>
                  )}
                </span>
                <span className="muted" title={formatTime(s.setAt)}>
                  {s.reason} · since {formatShort(s.setAt)}
                </span>
                <form action={staffSwitchAction}>
                  <input type="hidden" name="op" value="resume" />
                  <input type="hidden" name="area" value={s.area} />
                  <input type="hidden" name="scope" value={s.guildId || "all"} />
                  <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                    Resume
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted">Nothing is paused.</p>
        )}
        <form action={staffSwitchAction} className="filter-row">
          <input type="hidden" name="op" value="pause" />
          <label className="g-field" htmlFor="area">
            <span>Pause</span>
            <select className="g-input" id="area" name="area" required>
              {SWITCH_AREA_KEYS.map((k) => (
                <option key={k} value={k}>
                  {SWITCH_AREAS[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="g-field" htmlFor="scope">
            <span>Server ID, or empty for every server</span>
            <input
              className="g-input mono"
              id="scope"
              name="scope"
              inputMode="numeric"
              maxLength={20}
              defaultValue={prefill}
            />
          </label>
          <label className="g-field staff-grow" htmlFor="reason">
            <span>Why (kept in the audit)</span>
            <input className="g-input" id="reason" name="reason" maxLength={300} required />
          </label>
          <label className="g-field" htmlFor="confirm">
            <span>Type "pause"</span>
            <input className="g-input" id="confirm" name="confirm" maxLength={10} required />
          </label>
          <button type="submit" className="g-btn g-btn--primary">
            Pause
          </button>
        </form>
      </section>

      <section className="g-card card-col" id="notice" aria-labelledby="notice-title">
        <h2 className="card-title" id="notice-title">
          Banner
        </h2>
        {notice ? (
          <div className="staff-list">
            <div className={`site-notice site-notice--${notice.tone}`}>{notice.message}</div>
            <span className="muted">
              Up since {formatShort(notice.setAt)}
              {notice.until ? `, until ${formatTime(notice.until)}` : ", until taken down"}
            </span>
            <form action={staffNoticeAction}>
              <input type="hidden" name="op" value="clear" />
              <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                Take it down
              </button>
            </form>
          </div>
        ) : (
          <p className="muted">No banner. One shows at the top of every page, signed in or not.</p>
        )}
        <form action={staffNoticeAction} className="filter-row">
          <input type="hidden" name="op" value="set" />
          <label className="g-field staff-grow" htmlFor="message">
            <span>Text</span>
            <input
              className="g-input"
              id="message"
              name="message"
              maxLength={300}
              placeholder="Stream alerts are delayed. We're on it."
              required
            />
          </label>
          <label className="g-field" htmlFor="tone">
            <span>Look</span>
            <select className="g-input" id="tone" name="tone" defaultValue="info">
              <option value="info">Note</option>
              <option value="warn">Warning</option>
            </select>
          </label>
          <label className="g-field" htmlFor="hours">
            <span>For</span>
            <select className="g-input" id="hours" name="hours" defaultValue="4">
              <option value="1">1 hour</option>
              <option value="4">4 hours</option>
              <option value="24">1 day</option>
              <option value="72">3 days</option>
              <option value="">Until taken down</option>
            </select>
          </label>
          <button type="submit" className="g-btn g-btn--primary">
            {notice ? "Replace it" : "Put it up"}
          </button>
        </form>
      </section>

      <section className="g-card card-col" id="blocks" aria-labelledby="blocks-title">
        <h2 className="card-title" id="blocks-title">
          Blocked <span className="count">{blocks.length}</span>
        </h2>
        <p className="g-help">
          Garrison leaves a blocked server (and again if someone adds it back), and answers a
          blocked person only with "You can't use Garrison." Staff can't be blocked.
        </p>
        {blocks.length ? (
          <ul className="staff-list">
            {blocks.map((b) => (
              <li key={`${b.kind}:${b.targetId}`}>
                <span className="g-badge g-badge--alert">
                  {b.kind === "guild" ? "Server" : "Person"}
                </span>
                <a
                  className="mono"
                  href={
                    b.kind === "guild"
                      ? `/staff/servers/${b.targetId}`
                      : `/staff/users/${b.targetId}`
                  }
                >
                  {b.targetId}
                </a>
                <span className="muted">
                  {b.reason} · {formatShort(b.setAt)}
                </span>
                <form action={staffBlockAction}>
                  <input type="hidden" name="op" value="unblock" />
                  <input type="hidden" name="kind" value={b.kind} />
                  <input type="hidden" name="id" value={b.targetId} />
                  <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                    Unblock
                  </button>
                </form>
              </li>
            ))}
          </ul>
        ) : null}
        <form action={staffBlockAction} className="filter-row">
          <input type="hidden" name="op" value="block" />
          <label className="g-field" htmlFor="kind">
            <span>Block a</span>
            <select className="g-input" id="kind" name="kind" defaultValue="user">
              <option value="user">Person</option>
              <option value="guild">Server</option>
            </select>
          </label>
          <label className="g-field" htmlFor="block-id">
            <span>Discord ID</span>
            <input
              className="g-input mono"
              id="block-id"
              name="id"
              inputMode="numeric"
              maxLength={20}
              required
            />
          </label>
          <label className="g-field staff-grow" htmlFor="block-reason">
            <span>Why (kept in the audit)</span>
            <input className="g-input" id="block-reason" name="reason" maxLength={300} required />
          </label>
          <label className="g-field" htmlFor="block-confirm">
            <span>The ID again</span>
            <input
              className="g-input mono"
              id="block-confirm"
              name="confirm"
              inputMode="numeric"
              maxLength={20}
              required
            />
          </label>
          <button type="submit" className="g-btn g-btn--primary">
            Block
          </button>
        </form>
      </section>
    </StaffShell>
  );
}
