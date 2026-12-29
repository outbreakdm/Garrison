import {
  appealsOpen,
  type CaseAction,
  type CasesDay,
  casesByDay,
  caseTotals,
  cleanQuery,
  countOpenReports,
  entitlements,
  getAutomod,
  getAutomodRule,
  getGuildPlan,
  getOverview,
  getReportSettings,
  listAppeals,
  listEscalationRules,
  listRecentCases,
  listReports,
  REPORT_STATUSES,
  type ReportStatus,
  searchCases,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { CaseRow } from "@/components/CaseRow";
import { CopyButton } from "@/components/CopyButton";
import { EmptyState } from "@/components/EmptyState";
import { ActionBadge, plainMentions } from "@/components/format";
import { Chart } from "@/components/insights/Chart";
import { ListHead } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { MemberAvatar } from "@/components/MemberAvatar";
import { HeadNote, HeadSwitch } from "@/components/ModuleHead";
import { ActivityLayout } from "@/components/PageLayouts";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { SettingsNotice } from "@/components/settings";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels, searchMembers } from "@/lib/discord";
import { env } from "@/lib/env";
import { contentKey, readFlash } from "@/lib/flash";
import { pageStatus } from "@/lib/module-states";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { requestAction } from "../requests";
import { AutomodTab } from "./AutomodTab";
import { decide } from "./actions";
import { EscalationTab } from "./EscalationTab";
import { ReportsTab } from "./ReportsTab";

export const metadata: Metadata = { title: "Moderation" };

/** Cases are charted over this many days, and the list shows this many. */
const DAYS = 30;
const LATEST = 50;

/** One and several, as the filter pills and the chart's readout say them. */
const ACTIONS = [
  { key: "warn", one: "warning", many: "Warnings" },
  { key: "timeout", one: "timeout", many: "Timeouts" },
  { key: "kick", one: "kick", many: "Kicks" },
  { key: "ban", one: "ban", many: "Bans" },
  { key: "purge", one: "purge", many: "Purges" },
] as const satisfies readonly { key: CaseAction; one: string; many: string }[];

const total = (d: CasesDay) => Object.values(d).reduce((n, x) => n + x, 0);
/** "3 warnings, 1 ban": what a day's cases were. */
const kinds = (d: CasesDay) =>
  ACTIONS.flatMap(({ key, one, many }) => {
    const n = d[key];
    return n ? [`${n} ${n === 1 ? one : many.toLowerCase()}`] : [];
  }).join(", ") || undefined;

/** Moderation's tabs: the cases first (the daily job), then automod, then escalation. */
const WATCH_TABS = ["cases", "reports", "automod", "escalation"] as const;

export default async function WatchPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "watch");
  // On but can't work (a missing channel, a missing permission): said in the head.
  const status = await pageStatus(guild.id, "/watch");
  const query = await searchParams;
  const q = cleanQuery(query.q);
  const memberQuery = typeof query.member === "string" ? query.member.trim().slice(0, 32) : "";
  const show = ACTIONS.find((a) => a.key === query.show)?.key;
  const db = await getDb();
  const [
    cases,
    recent,
    perDay,
    totals,
    rules,
    { watch: w },
    channels,
    found,
    appealsOn,
    appeals,
    flash,
    am,
    plan,
    roles,
    patternRule,
    reportSettings,
    reports,
    openReports,
  ] = await Promise.all([
    q ? searchCases(db, guild.id, q, LATEST) : listRecentCases(db, guild.id, LATEST, show),
    // What automod did lately, beside the list, whatever the list is filtered to.
    listRecentCases(db, guild.id, LATEST),
    casesByDay(db, guild.id, DAYS),
    caseTotals(db, guild.id),
    listEscalationRules(db, guild.id),
    getOverview(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    // null means Discord didn't answer, which the page says rather than showing nobody.
    memberQuery ? searchMembers(guild.id, memberQuery).catch(() => null) : null,
    appealsOpen(db, guild.id),
    listAppeals(db, guild.id),
    readFlash(),
    getAutomod(db, guild.id),
    getGuildPlan(db, guild.id),
    listGuildRoles(guild.id).catch(() => []),
    getAutomodRule(db, guild.id),
    getReportSettings(db, guild.id),
    listReports(
      db,
      guild.id,
      typeof query.status === "string"
        ? (REPORT_STATUSES.find((s) => s === query.status) ?? null)
        : null,
      50,
    ),
    countOpenReports(db, guild.id),
  ]);
  const reportFilter =
    typeof query.status === "string"
      ? ((REPORT_STATUSES.find((s) => s === query.status) ?? null) as ReportStatus | null)
      : null;
  // What Discord said about the patterns, from the bot's record of the rule it keeps.
  const patternState = !am.regexPatterns.length
    ? null
    : !am.enabled
      ? { tone: "off", text: "Automod is off, so Discord isn't blocking these yet." }
      : patternRule?.error
        ? { tone: "warn", text: `Discord refused the last list: ${patternRule.error}` }
        : patternRule?.ruleId
          ? {
              tone: "ok",
              text: "In Discord's AutoMod as “Garrison: blocked patterns”. Changes reach it within a minute.",
            }
          : { tone: "off", text: "Garrison gives these to Discord within a minute of saving." };
  const appealUrl = `${env().APP_URL}/appeal/${guild.id}`;
  const now = Date.now();
  const when = (at: Date) => ago(at, now);
  const base = `/servers/${guild.id}/watch`;
  const caught = recent.filter((c) => c.source === "automod").slice(0, 6);
  const all = total(totals);
  return (
    <>
      <div className="page-head">
        <div>
          <h1>Moderation</h1>
          <p>Automod, the members you act on, every case and the escalation ladder.</p>
        </div>
        <HeadSwitch
          key={contentKey(am)}
          label="Automod"
          name="enabled"
          form="automod-form"
          defaultChecked={am.enabled}
        />
        {status.state === "blocked" ? (
          <HeadNote
            reason={status.reason ?? "Something it needs is missing."}
            href={"#settings"}
            action={"Pick another"}
          />
        ) : null}
      </div>
      <PageTabs
        label="Moderation"
        tabs={[
          { id: "cases", label: "Cases", count: appeals.open.length },
          { id: "reports", label: "Reports", count: openReports },
          { id: "automod", label: "Automod" },
          {
            id: "escalation",
            label: "Escalation and appeals",
            blocked: status.state === "blocked",
          },
        ]}
      />

      <RequestsPanel
        guildId={guild.id}
        kinds={["undo_case", "undo_cases", "mod_action", "purge"]}
        query={query}
      />
      <SettingsNotice query={query} />
      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : null}
      {flash?.error ? (
        <div className="notice" role="alert">
          {flash.error}
        </div>
      ) : null}

      <TabPanel id="cases" tabs={WATCH_TABS}>
        <ActivityLayout
          main={
            <>
              {appealsOn || appeals.open.length || appeals.decided.length ? (
                <section
                  className={`g-card queue${appeals.open.length ? "" : " queue--quiet"}`}
                  id="appeals"
                  aria-labelledby="appeals-title"
                >
                  <div className="queue__head">
                    <h2 className="card-title" id="appeals-title">
                      Appeals <span className="count">{appeals.open.length}</span>
                    </h2>
                    <span className="appeal-link">
                      <a
                        className="appeal-link__open"
                        href={appealUrl}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Appeal page
                      </a>
                      <CopyButton text={appealUrl} />
                    </span>
                  </div>
                  {appeals.open.length ? (
                    <ListRows>
                      {appeals.open.map((a) => (
                        <li key={a.id} className="rec-row">
                          <RecordSheet
                            id={`appeal-${a.id}`}
                            title={`${a.username}'s appeal`}
                            about={
                              a.caseNumber
                                ? `About case #${a.caseNumber}, sent ${when(a.createdAt)}.`
                                : `Sent ${when(a.createdAt)}.`
                            }
                            triggerLabel={`Answer ${a.username}'s appeal`}
                            row={
                              <RowInside
                                name={a.username}
                                detail={a.body}
                                meta={`${a.caseNumber ? `case #${a.caseNumber} · ` : ""}${when(a.createdAt)}`}
                              />
                            }
                            foot={
                              <>
                                <Link
                                  className="g-btn g-btn--ghost"
                                  href={`${base}/member/${a.userId}`}
                                  prefetch={false}
                                  transitionTypes={["nav"]}
                                >
                                  Their record
                                </Link>
                                <button
                                  type="submit"
                                  form={`answer-${a.id}`}
                                  name="decision"
                                  value="deny"
                                  className="g-btn g-btn--secondary"
                                >
                                  Deny
                                </button>
                                <button
                                  type="submit"
                                  form={`answer-${a.id}`}
                                  name="decision"
                                  value="accept"
                                  className="g-btn g-btn--primary"
                                >
                                  Accept
                                </button>
                              </>
                            }
                          >
                            <p className="rec-words">{a.body}</p>
                            <form
                              id={`answer-${a.id}`}
                              action={decide}
                              className="sheet-form"
                              data-need="manager"
                            >
                              <input type="hidden" name="guildId" value={guild.id} />
                              <input type="hidden" name="appealId" value={a.id} />
                              <label className="g-field" htmlFor={`resp-${a.id}`}>
                                <span className="field-label">Your reply</span>
                                <textarea
                                  className="g-input"
                                  id={`resp-${a.id}`}
                                  name="response"
                                  rows={3}
                                  maxLength={1000}
                                />
                                <span className="g-help">They see it with the decision.</span>
                              </label>
                              {a.caseNumber ? (
                                <label className="check">
                                  <input type="checkbox" name="undo" defaultChecked />
                                  <span>If accepted, undo case #{a.caseNumber}</span>
                                </label>
                              ) : null}
                            </form>
                          </RecordSheet>
                        </li>
                      ))}
                    </ListRows>
                  ) : (
                    <p className="queue__empty muted">No appeals waiting.</p>
                  )}
                  {appeals.decided.length ? (
                    <p className="g-help">
                      Last 30 days:{" "}
                      {appeals.decided
                        .map(
                          (a) =>
                            `${a.username}'s appeal ${a.status === "accepted" ? "accepted" : "denied"} by ${a.reviewerName ?? "staff"}`,
                        )
                        .join(" · ")}
                    </p>
                  ) : null}
                </section>
              ) : null}
              {all ? (
                <section className="g-card card-col" aria-labelledby="cases-chart">
                  <div className="card-head">
                    <h2 className="card-title" id="cases-chart">
                      Cases a day
                    </h2>
                    <span className="g-help">Last {DAYS} days.</span>
                  </div>
                  <Chart
                    label={`Cases a day, last ${DAYS} days`}
                    points={dayPoints(perDay, (d) => ({ value: total(d), note: kinds(d) }))}
                    names={{ value: "cases" }}
                    empty={`No cases in the last ${DAYS} days.`}
                  />
                </section>
              ) : null}
              {all || q ? (
                <ListHead
                  title={q ? `Cases matching “${q}”` : undefined}
                  filters={
                    q || !all
                      ? []
                      : [
                          { key: "", label: "All", n: all, href: base },
                          ...ACTIONS.filter((a) => totals[a.key] || a.key === show).map((a) => ({
                            key: a.key,
                            label: a.many,
                            n: totals[a.key] ?? 0,
                            href: `${base}?show=${a.key}`,
                          })),
                        ]
                  }
                  current={show ?? ""}
                  action={
                    <search>
                      <form className="row-between" method="get">
                        <label className="sr-only" htmlFor="case-search">
                          Search member or case number
                        </label>
                        <input
                          id="case-search"
                          className="g-input g-input--sm"
                          name="q"
                          type="search"
                          maxLength={64}
                          placeholder="Member or case #"
                          defaultValue={q ?? ""}
                        />
                        {q ? (
                          <Link className="g-btn g-btn--ghost" href={base}>
                            Clear
                          </Link>
                        ) : null}
                      </form>
                    </search>
                  }
                />
              ) : null}
              <section className="g-card" aria-label="Cases">
                {cases.length ? (
                  <ListRows tags="short">
                    {cases.map((c) => (
                      <CaseRow
                        key={c.id}
                        c={c}
                        guildId={guild.id}
                        ago={when}
                        undoFrom="watch"
                        pick="bulk-cases"
                      />
                    ))}
                  </ListRows>
                ) : q || show ? (
                  <p className="g-help">
                    {q ? `No case matches “${q}”.` : "No cases of this kind yet."}
                  </p>
                ) : (
                  <EmptyState compact mark="cases" title="No cases yet">
                    Every warn, timeout, kick and ban gets a numbered case here, with who did it and
                    an Undo. Search for a member to act from the dashboard.
                  </EmptyState>
                )}
                {/* Several at once: shows once a case is ticked, counts them, asks once. */}
                <form id="bulk-cases" action={requestAction} className="bulk-bar">
                  <input type="hidden" name="guildId" value={guild.id} />
                  <input type="hidden" name="page" value="watch" />
                  <input type="hidden" name="kind" value="undo_cases" />
                  <span className="bulk-bar__count" aria-live="polite">
                    selected, up to 10 at a time
                  </span>
                  <details className="confirm">
                    <summary className="confirm__toggle g-btn g-btn--ghost g-btn--sm">
                      Undo selected…
                    </summary>
                    <button type="submit" className="g-btn g-btn--danger g-btn--sm">
                      Yes, undo them
                    </button>
                  </details>
                </form>
              </section>
              {cases.length === LATEST ? (
                <p className="g-help">
                  The latest {LATEST}. Search a member or a case number for older ones.
                </p>
              ) : null}
            </>
          }
          side={
            <>
              <section className="g-card card-col" id="moderate" aria-labelledby="moderate-title">
                <h2 className="card-title" id="moderate-title">
                  Moderate a member
                </h2>
                <p className="g-help">Warn, time out, kick or ban, and see their cases and rank.</p>
                <search>
                  <form className="side-search" method="get" action="#moderate">
                    <label className="sr-only" htmlFor="member-search">
                      Member name or user ID
                    </label>
                    <input
                      id="member-search"
                      className="g-input"
                      name="member"
                      type="search"
                      maxLength={32}
                      required
                      placeholder="Name or user ID"
                      defaultValue={memberQuery}
                    />
                    <button type="submit" className="g-btn g-btn--primary">
                      Find
                    </button>
                  </form>
                </search>
                {memberQuery ? (
                  found === null ? (
                    <span className="notice" role="alert">
                      Discord didn't answer. Try again in a moment.
                    </span>
                  ) : found.length ? (
                    <ul className="member-list">
                      {found.map((m) => (
                        <li key={m.id}>
                          <Link
                            className="member-row"
                            href={`/servers/${guild.id}/watch/member/${m.id}`}
                            transitionTypes={["nav"]}
                          >
                            <MemberAvatar name={m.name} src={m.avatar} />
                            <span className="member-row__name">
                              {m.name}
                              <span className="mono">
                                {m.username}
                                {m.bot ? " · bot" : ""}
                                {m.joinedAt ? "" : " · not in the server"}
                              </span>
                            </span>
                            <span className="g-btn g-btn--ghost">Open</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">
                      Nobody's name starts with “{memberQuery}”. To ban someone who isn't in the
                      server, search their user ID.
                    </p>
                  )
                ) : null}
                <RecordSheet
                  id="clear"
                  openFor="clear"
                  title="Clear messages"
                  about="Deletes a channel's most recent messages. This can't be undone."
                  button={{ label: "Clear messages…" }}
                  foot={
                    <button type="submit" form="clear-form" className="g-btn g-btn--danger">
                      Delete messages
                    </button>
                  }
                >
                  <form id="clear-form" action={requestAction} className="sheet-form">
                    <input type="hidden" name="guildId" value={guild.id} />
                    <input type="hidden" name="page" value="watch" />
                    <input type="hidden" name="kind" value="purge" />
                    <label className="g-field" htmlFor="purge-channel">
                      <span className="field-label">Channel</span>
                      <select
                        className="g-input"
                        id="purge-channel"
                        name="channelId"
                        required
                        defaultValue=""
                      >
                        <option value="" disabled>
                          Pick a channel
                        </option>
                        {channels.map((c) => (
                          <option key={c.id} value={c.id}>
                            #{c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <div className="field-row">
                      <label className="g-field" htmlFor="purge-amount">
                        <span>How many</span>
                        <input
                          className="g-input"
                          id="purge-amount"
                          name="amount"
                          type="number"
                          min={1}
                          max={100}
                          required
                          defaultValue={20}
                        />
                      </label>
                      <label className="g-field" htmlFor="purge-user">
                        <span>Only from user ID</span>
                        <input
                          className="g-input"
                          id="purge-user"
                          name="userId"
                          inputMode="numeric"
                          pattern="\d{17,20}"
                          placeholder="Everyone"
                        />
                      </label>
                    </div>
                    <label className="g-field" htmlFor="purge-reason">
                      <span className="field-label">Reason</span>
                      <input className="g-input" id="purge-reason" name="reason" maxLength={512} />
                    </label>
                    <p className="g-help">
                      100 at most. Pinned messages and ones older than 14 days are kept.
                    </p>
                  </form>
                </RecordSheet>
              </section>

              <section className="g-card card-col" aria-labelledby="caught-title">
                <h2 className="card-title" id="caught-title">
                  Caught by automod
                </h2>
                {caught.length ? (
                  <ul className="feed">
                    {caught.map((c) => (
                      <li className="feed__item" key={c.id}>
                        <ActionBadge action={c.action} />
                        <span className="feed__what">
                          {c.targetId ? (
                            <Link href={`/servers/${guild.id}/watch/member/${c.targetId}`}>
                              {c.targetTag ?? c.targetId}
                            </Link>
                          ) : (
                            (c.targetTag ?? "Someone")
                          )}
                          {c.reason ? (
                            <span className="muted"> · {plainMentions(c.reason)}</span>
                          ) : null}
                        </span>
                        <span className="feed__when">{when(c.createdAt)}</span>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="feed__empty">
                    Nothing yet. What automod removes and who it warns shows up here.
                  </p>
                )}
              </section>
            </>
          }
        />
      </TabPanel>

      <TabPanel id="reports" tabs={WATCH_TABS}>
        <ReportsTab
          guildId={guild.id}
          settings={reportSettings}
          reports={reports}
          filter={reportFilter}
          channels={channels}
          roles={roles}
          logChannelId={w?.logChannelId ?? null}
          now={now}
        />
      </TabPanel>

      <TabPanel id="automod" tabs={WATCH_TABS}>
        <AutomodTab
          guildId={guild.id}
          am={am}
          ent={entitlements(plan)}
          roles={roles}
          channels={channels}
          patternState={patternState}
        />
      </TabPanel>

      <TabPanel id="escalation" tabs={WATCH_TABS}>
        <EscalationTab
          guildId={guild.id}
          watch={w}
          rules={rules}
          channels={channels}
          appealsOn={appealsOn}
          appealUrl={appealUrl}
        />
      </TabPanel>
    </>
  );
}
