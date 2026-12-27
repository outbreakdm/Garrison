import {
  ANALYTICS_RANGES,
  type AnalyticsRange,
  entitlements,
  getGuildPlan,
  getOpsTimezone,
  getTicketConfig,
  historyDays,
  listTicketTopics,
  type TicketPeriod,
  type TicketStaffRow,
  ticketDays,
  ticketHours,
  ticketOpenNow,
  ticketPeriod,
  ticketQueueCounts,
  ticketStaff,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { ProTag } from "@/components/cards/CardEditor";
import { Chart } from "@/components/insights/Chart";
import { ProUpsell } from "@/components/ProUpsell";
import { getDb } from "@/lib/db";
import { requireGuildAccess } from "@/lib/session";
import { TicketsHead } from "../TicketsHead";
import { bucketKeys, dayLabel, goalLabel, span } from "../when";

export const metadata: Metadata = { title: "Ticket analytics" };

const DAY = 86_400_000;
const pct = (n: number | null) => (n === null ? "—" : `${Math.round(n * 100)}%`);
const share = (n: number, of: number) => (of ? n / of : null);
const one = (n: number | null) => (n === null ? "—" : (Math.round(n * 10) / 10).toString());

/**
 * "17% more than the 30 days before", "38% faster than ...", "Same as ...": a tile's
 * comparison. `lowerIsBetter` turns more/less into faster/slower. Null without a before.
 */
function compare(
  now: number | null,
  before: number | null,
  days: string,
  opts: { time?: boolean; points?: boolean } = {},
) {
  if (now === null || before === null) return null;
  const than = `the ${days} before`;
  if (opts.points) {
    const d = Math.round((now - before) * 100);
    if (Math.abs(d) < 1) return { text: `Same as ${than}`, tone: "flat" };
    return {
      text: `${Math.abs(d)} points ${d > 0 ? "up" : "down"} on ${than}`,
      tone: d > 0 ? "good" : "bad",
    };
  }
  if (before === 0) return now === 0 ? { text: `Same as ${than}`, tone: "flat" } : null;
  const d = Math.round(((now - before) / before) * 100);
  if (Math.abs(d) < 2) return { text: `Same as ${than}`, tone: "flat" };
  if (opts.time)
    return {
      text: `${Math.abs(d)}% ${d < 0 ? "faster" : "slower"} than ${than}`,
      tone: d < 0 ? "good" : "bad",
    };
  return { text: `${Math.abs(d)}% ${d > 0 ? "more" : "fewer"} than ${than}`, tone: "flat" };
}

function Tile({
  label,
  value,
  note,
  delta,
  tone,
}: {
  label: string;
  value: string;
  note?: string | null;
  delta?: { text: string; tone: string } | null;
  tone?: "caution";
}) {
  return (
    <div className="stat-tile">
      <span className="stat-tile__label">{label}</span>
      <span className="stat-tile__value">{value}</span>
      {delta ? (
        <span className={`stat-tile__note stat-tile__note--${delta.tone}`}>{delta.text}</span>
      ) : note ? (
        <span className={`stat-tile__note${tone ? ` stat-tile__note--${tone}` : ""}`}>{note}</span>
      ) : null}
    </div>
  );
}

/** One number in a card's list: what it is, what it means, and how it moved. */
function Num({
  name,
  value,
  note,
  delta,
}: {
  name: string;
  value: string;
  note?: ReactNode;
  delta?: { text: string; tone: string } | null;
}) {
  return (
    <div className="num-row">
      <dt className="num-row__name">
        {name}
        {note ? <span className="num-row__note">{note}</span> : null}
      </dt>
      <dd className="num-row__value">
        {value}
        {delta ? (
          <span className={`num-row__note stat-tile__note--${delta.tone}`}>{delta.text}</span>
        ) : null}
      </dd>
    </div>
  );
}

const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const hourLabel = (h: number) => `${String(h).padStart(2, "0")}:00`;

export default async function TicketAnalyticsPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "parley");
  const query = await searchParams;
  const db = await getDb();
  const [config, plan, tz, topics, counts] = await Promise.all([
    getTicketConfig(db, guild.id),
    getGuildPlan(db, guild.id),
    getOpsTimezone(db, guild.id),
    listTicketTopics(db, guild.id),
    ticketQueueCounts(db, guild.id),
  ]);
  const ent = entitlements(plan);
  const deep = ent["tickets.stats"];
  const asked = ANALYTICS_RANGES.find((r) => r.key === query.range);
  const range = asked && (deep || !asked.pro) ? asked : ANALYTICS_RANGES[1];
  const types = new Map(topics.map((t) => [t.id, t.label]));
  for (const p of config.panels) for (const t of p.topics) types.set(t.id, t.label);
  const topic = typeof query.topic === "string" && types.has(query.topic) ? query.topic : null;

  const now = new Date();
  const since = new Date(now.getTime() - range.days * DAY);
  // The window before, for comparison, only while the plan still keeps its tickets.
  const kept = historyDays(ent);
  const before =
    range.days * 2 <= kept
      ? { since: new Date(since.getTime() - range.days * DAY), until: since }
      : null;
  const w = { since, until: now, topicId: topic };
  const week = range.days > 90;
  const target = config.replyTargetMinutes;
  const [cur, prev, openNow, days, hours, staff] = await Promise.all([
    ticketPeriod(db, guild.id, w, target),
    before
      ? ticketPeriod(db, guild.id, { ...before, topicId: topic }, target)
      : Promise.resolve(null),
    ticketOpenNow(db, guild.id, topic),
    ticketDays(db, guild.id, w, tz, week),
    deep ? ticketHours(db, guild.id, w, tz) : Promise.resolve(null),
    deep ? ticketStaff(db, guild.id, w) : Promise.resolve(null as TicketStaffRow[] | null),
  ]);
  const p = (k: keyof TicketPeriod) => (prev ? (prev[k] as number | null) : null);
  const label = `${range.label}`;
  const keys = bucketKeys(since, now, tz, week);
  const series = keys.map((key) => ({
    key,
    ...(days.get(key) ?? { opened: 0, closed: 0, stillOpen: 0 }),
  }));
  const base = `/servers/${guild.id}/parley/analytics`;
  const linkFor = (r: AnalyticsRange) => {
    const q = new URLSearchParams({ range: r });
    if (topic) q.set("topic", topic);
    return `${base}?${q}`;
  };
  const unit = week ? "week" : "day";
  const maxHour = hours ? Math.max(1, ...hours.flat()) : 1;
  const tzName =
    new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "short" })
      .formatToParts(now)
      .find((x) => x.type === "timeZoneName")?.value ?? tz;

  return (
    <>
      <TicketsHead
        guildId={guild.id}
        here="analytics"
        waiting={counts.staff}
        panels={config.panels.length}
        intro={`How your support team is doing. Days and hours are in the server's time zone (${tzName}).`}
      />

      <div className="inbox-bar">
        <form method="get" className="inbox-bar__type">
          <input type="hidden" name="range" value={range.key} />
          <label className="sr-only" htmlFor="analytics-topic">
            Ticket type
          </label>
          <AutoSubmitSelect
            className="g-input g-input--sm"
            id="analytics-topic"
            name="topic"
            defaultValue={topic ?? ""}
          >
            <option value="">All ticket types</option>
            {[...types].map(([id, name]) => (
              <option key={id} value={id}>
                {name}
              </option>
            ))}
          </AutoSubmitSelect>
          <noscript>
            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
              Filter
            </button>
          </noscript>
        </form>
        <nav className="seg analytics-range" aria-label="Range">
          {ANALYTICS_RANGES.map((r) =>
            r.pro && !deep ? (
              <span
                key={r.key}
                className="seg__item seg__item--locked"
                title="Part of Garrison Pro"
              >
                {r.label} <ProTag on={false} />
              </span>
            ) : (
              <Link
                key={r.key}
                className="seg__item"
                href={linkFor(r.key)}
                aria-current={r.key === range.key ? "page" : undefined}
              >
                {r.label}
              </Link>
            ),
          )}
        </nav>
      </div>

      <section className="stat-grid" aria-label="At a glance">
        <Tile
          label="Opened"
          value={String(cur.opened)}
          delta={compare(cur.opened, p("opened"), label)}
          note={`In the last ${label}`}
        />
        <Tile
          label="Closed"
          value={String(cur.closed)}
          delta={compare(cur.closed, p("closed"), label)}
          note={`In the last ${label}`}
        />
        <Tile
          label="First reply"
          value={span(cur.firstResponse)}
          delta={compare(cur.firstResponse, p("firstResponse"), label, { time: true })}
          note="Median wait"
        />
        <Tile
          label="Open now"
          value={String(openNow.open)}
          note={
            openNow.open
              ? `${openNow.waitingOnTeam} waiting on your team${openNow.onHold ? `, ${openNow.onHold} on hold` : ""}`
              : "Nothing open"
          }
          tone={openNow.waitingOnTeam ? "caution" : undefined}
        />
      </section>

      <section className="g-card card-col" aria-labelledby="a-days">
        <div className="card-head">
          <h2 className="card-title" id="a-days">
            Opened and closed per {unit}
          </h2>
          <span className="g-help">Last {label}.</span>
        </div>
        <Chart
          label={`Tickets opened and closed per ${unit}, last ${label}`}
          names={{ value: "opened", down: "closed" }}
          points={series.map((d) => ({
            label: `${week ? "Week of " : ""}${dayLabel(d.key)}`,
            value: d.opened,
            down: d.closed,
            note: d.stillOpen ? `${d.stillOpen} still open` : undefined,
          }))}
          empty="Tickets show here once members open them."
        />
      </section>

      <div className="num-cards">
        <section className="g-card" aria-labelledby="a-speed">
          <h2 className="card-title" id="a-speed">
            Speed
          </h2>
          <dl className="num-rows">
            <Num
              name="Replied within goal"
              value={pct(cur.withinTarget)}
              delta={compare(cur.withinTarget, p("withinTarget"), label, { points: true })}
              note={
                <>
                  Goal: {goalLabel(target)}.{" "}
                  <Link href={`/servers/${guild.id}/parley?tab=setup&edit=goal`}>Change it</Link>
                </>
              }
            />
            <Num
              name="Time to claim"
              value={span(cur.claim)}
              delta={compare(cur.claim, p("claim"), label, { time: true })}
              note="Median until someone on staff took it"
            />
            <Num
              name="Time to close"
              value={span(cur.resolution)}
              delta={compare(cur.resolution, p("resolution"), label, { time: true })}
              note="Median from opening to closing"
            />
            <Num
              name="Age of open tickets"
              value={span(openNow.backlogAge)}
              note="Median, for tickets open now"
            />
          </dl>
        </section>

        <section className="g-card" aria-labelledby="a-outcomes">
          <h2 className="card-title" id="a-outcomes">
            Outcomes
          </h2>
          <dl className="num-rows">
            <Num
              name="Rating"
              value={cur.rating === null ? "—" : `${one(cur.rating)} / 5`}
              note={
                cur.rated ? (
                  `${cur.rated} ${cur.rated === 1 ? "rating" : "ratings"}, ${pct(share(cur.rated, cur.closed))} of closed tickets`
                ) : config.ratings ? (
                  "No ratings yet"
                ) : (
                  <Link href={`/servers/${guild.id}/parley?tab=setup#setup`}>Turn on ratings</Link>
                )
              }
            />
            <Num
              name="Solved in one reply"
              value={pct(share(cur.oneReply, cur.closed))}
              note={`Of ${cur.closed} closed ${cur.closed === 1 ? "ticket" : "tickets"}`}
            />
            <Num
              name="Closed without a reply"
              value={pct(share(cur.noReply, cur.closed))}
              note={`${cur.noReply} ${cur.noReply === 1 ? "ticket" : "tickets"}`}
            />
            <Num
              name="Reopened"
              value={pct(share(cur.reopened, cur.closed))}
              note={`${cur.reopened} ${cur.reopened === 1 ? "ticket" : "tickets"}`}
            />
            <Num
              name="Messages per ticket"
              value={one(cur.messages)}
              note={
                cur.messages === null
                  ? null
                  : `Team ${one(cur.staffMessages)}, member ${one(cur.memberMessages)}`
              }
            />
          </dl>
        </section>
      </div>
      <p className="g-help">
        {before ? `Compared with the ${label} before. ` : ""}Closed tickets are kept {kept} days on
        this plan, so analytics reach back that far.
      </p>

      {hours && staff ? (
        <>
          <section className="g-card a-heat" aria-labelledby="a-hours">
            <div>
              <h2 className="card-title" id="a-hours">
                Busiest hours
              </h2>
              <p className="g-help">When tickets are opened, by day and hour ({tzName}).</p>
            </div>
            <div
              className="heat"
              role="img"
              aria-label="Tickets opened by day of the week and hour of the day"
            >
              <span />
              {Array.from({ length: 24 }, (_, h) => (
                <span className="heat__hour" key={`h${hourLabel(h)}`}>
                  {h % 6 === 0 ? String(h).padStart(2, "0") : ""}
                </span>
              ))}
              {hours.map((row, d) => (
                <div className="heat__row" key={DAYS[d]}>
                  <span className="heat__day">{DAYS[d]}</span>
                  {row.map((n, h) => (
                    <span
                      key={`${DAYS[d]}${hourLabel(h)}`}
                      className={`heat__cell heat__cell--${n ? Math.max(1, Math.ceil((n / maxHour) * 4)) : 0}`}
                      title={`${DAYS[d]} ${hourLabel(h)}: ${n} ${n === 1 ? "ticket" : "tickets"}`}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>

          <section className="g-card table-card" aria-labelledby="a-staff">
            <div className="table-card__head row-between">
              <h2 className="card-title" id="a-staff">
                Each staff member
              </h2>
              <span className="g-help">Last {label}</span>
            </div>
            {staff.length ? (
              <div className="table-scroll">
                <table className="g-table">
                  <thead>
                    <tr>
                      <th scope="col">Staff</th>
                      <th scope="col" className="num">
                        Replies
                      </th>
                      <th scope="col" className="num">
                        Tickets
                      </th>
                      <th scope="col" className="num">
                        Claimed
                      </th>
                      <th scope="col" className="num">
                        Closed
                      </th>
                      <th scope="col" className="num">
                        First reply
                      </th>
                      <th scope="col" className="num">
                        Rating
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {staff.map((s) => (
                      <tr key={s.id}>
                        <td>{s.name}</td>
                        <td className="num">{s.replies}</td>
                        <td className="num">{s.tickets}</td>
                        <td className="num">{s.claimed}</td>
                        <td className="num">{s.closed}</td>
                        <td className="num">{span(s.firstResponse)}</td>
                        <td className="num">
                          {s.rating === null ? "—" : `${one(s.rating)} (${s.rated})`}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="muted table-card__foot">No staff replies in this range yet.</p>
            )}
            <p className="g-help table-card__foot">
              First reply and rating are for the tickets each person claimed. Replies count messages
              written in tickets, from Discord or the dashboard.
            </p>
          </section>
        </>
      ) : (
        <ProUpsell guildId={guild.id}>
          Deeper ticket analytics: each staff member's replies, claims, speed and ratings, the
          busiest hours of the week, and 90-day and yearly ranges.
        </ProUpsell>
      )}
    </>
  );
}
