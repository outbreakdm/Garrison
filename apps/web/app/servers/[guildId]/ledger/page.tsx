import { ledgerTypeLabels } from "@garrison/brand";
import {
  entitlements,
  getGuildPlan,
  getLedgerSettings,
  type LedgerEvent,
  ledgerByDay,
  searchLedger,
  topInviters,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { AutoSaveCard } from "@/components/AutoSave";
import { EditSheet } from "@/components/EditSheet";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { Chart } from "@/components/insights/Chart";
import { ListHead } from "@/components/ListHead";
import { ListRows, RowInside } from "@/components/ListRow";
import { HeadNote, HeadStatus } from "@/components/ModuleHead";
import { SetupLayout } from "@/components/PageLayouts";
import { PageTabs, TabPanel } from "@/components/PageTabs";
import { ProUpsell } from "@/components/ProUpsell";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RecValue } from "@/components/RecValue";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { ChannelSelect, SettingsNotice } from "@/components/settings";
import { dayPoints } from "@/lib/chart-days";
import { getDb } from "@/lib/db";
import { listTextChannels, memberNames, searchMembers } from "@/lib/discord";
import { kindOf, LOG_KINDS, type LogKind, logQuery, readLogFilter } from "@/lib/log-kinds";
import { isSnowflake } from "@/lib/security";
import { requireGuildAccess } from "@/lib/session";
import { ago } from "../parley/when";
import { saveLedger, undoChange } from "../settings/actions";

export const metadata: Metadata = { title: "Logs" };

const PAGE = 50;

/** A day's events by kind: { members: 3, voice: 12 }. */
function byKind(day: Record<string, number>) {
  const out: Partial<Record<LogKind, number>> = {};
  for (const [type, n] of Object.entries(day)) {
    const kind = kindOf(type);
    if (kind) out[kind] = (out[kind] ?? 0) + n;
  }
  return out;
}
const total = (day: Record<string, number>) => Object.values(day).reduce((n, x) => n + x, 0);
/** Logs' tabs: the events themselves, then where they go and how long they stay. */
const LOGS_TABS = ["events", "setup"] as const;

export default async function LedgerPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "ledger");
  const q = await searchParams;
  // Filters come from the URL: accept only known shapes, ignore anything else.
  // A member by name or ID: a name is looked up in the server, its first match is used.
  const userQuery = (q.user ?? "").trim().replace(/^@/, "").slice(0, 32);
  let user = isSnowflake(userQuery) ? userQuery : undefined;
  if (!user && userQuery) user = (await searchMembers(guild.id, userQuery).catch(() => []))[0]?.id;
  const userNotFound = Boolean(userQuery && !user);
  const filter = readLogFilter(q);
  const before = q.before && /^\d{1,15}$/.test(q.before) ? Number(q.before) : undefined;
  const db = await getDb();
  const settings = await getLedgerSettings(db, guild.id);
  // No further back than events are kept, or the chart's start would read as quiet days.
  const days = Math.min(30, settings.retentionDays);
  const [events, perDay, channels, inviters, plan] = await Promise.all([
    searchLedger(db, { ...logQuery(filter, user), guildId: guild.id, before, limit: PAGE }),
    ledgerByDay(db, guild.id, days),
    listTextChannels(guild.id).catch(() => []),
    topInviters(db, guild.id),
    getGuildPlan(db, guild.id),
  ]);
  const names = await memberNames(
    guild.id,
    events.flatMap((e) => [e.actorId, e.targetId]).filter((id): id is string => Boolean(id)),
  );
  const canExport = entitlements(plan)["ledger.export"];
  const base = `/servers/${guild.id}/ledger`;
  /** This page's address with some filters changed. */
  const at = (change: Record<string, string | undefined> = {}, path = base) => {
    const all = { user, ...filter, ...change };
    const query = new URLSearchParams(
      Object.entries(all).filter((e): e is [string, string] => Boolean(e[1])),
    );
    return query.size ? `${path}?${query}` : path;
  };
  const filtered = Boolean(user || Object.values(filter).some(Boolean));
  const ledgerChannel = channels.find((c) => c.id === settings.channelId);
  const channelName = new Map(channels.map((c) => [c.id, `#${c.name}`]));
  const last = events.at(-1);
  const now = Date.now();
  const kinds = perDay.map(byKind);
  const any = perDay.some((d) => total(d) > 0);
  const saves = {
    action: saveLedger,
    undo: undoChange,
    guildId: guild.id,
    stamp: settings.updatedAt.getTime(),
  };

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Logs</h1>
          <p>
            Who did what, kept {settings.retentionDays} days.{" "}
            {settings.keepMessageText
              ? "The text of deleted and edited messages is kept too."
              : "Message text isn't kept."}
          </p>
        </div>
        {settings.channelId && !ledgerChannel ? (
          <HeadNote
            reason="Its log channel was deleted, so nothing is posted."
            href="#settings"
            action="Pick another"
          />
        ) : (
          <HeadStatus
            on
            text={
              ledgerChannel
                ? `Kept here and posted to #${ledgerChannel.name}`
                : "Kept here, not posted"
            }
            href={ledgerChannel ? undefined : "#settings"}
            action="Post them too"
          />
        )}
      </div>
      <PageTabs
        label="Logs"
        tabs={[
          { id: "events", label: "Events" },
          { id: "setup", label: "Setup", blocked: Boolean(settings.channelId && !ledgerChannel) },
        ]}
      />
      <SettingsNotice query={q} />
      {userNotFound ? (
        <div className="notice" role="status">
          No member here matches “{userQuery}”. Showing every event; try their user ID.
        </div>
      ) : null}

      <TabPanel id="events" tabs={LOGS_TABS}>
        {any ? (
          <section className="g-card card-col" aria-labelledby="log-chart">
            <div className="card-head">
              <h2 className="card-title" id="log-chart">
                Events a day
              </h2>
              <span className="g-help">Last {days} days.</span>
            </div>
            <dl className="profile-nums">
              {LOG_KINDS.map((k) => (
                <div key={k.key}>
                  <dt>{k.label}</dt>
                  <dd>{kinds.reduce((n, d) => n + (d[k.key] ?? 0), 0).toLocaleString("en-US")}</dd>
                </div>
              ))}
            </dl>
            <Chart
              label={`Events a day, last ${days} days`}
              points={dayPoints(perDay, (d) => {
                const k = byKind(d);
                return {
                  value: total(d),
                  note:
                    LOG_KINDS.flatMap((x) => (k[x.key] ? [`${x.label} ${k[x.key]}`] : [])).join(
                      ", ",
                    ) || undefined,
                };
              })}
              names={{ value: "events" }}
              empty={`Nothing logged in the last ${days} days.`}
            />
          </section>
        ) : null}
        <ListHead
          filters={[
            { key: "", label: "All", href: at({ kind: undefined, type: undefined }) },
            ...LOG_KINDS.map((k) => ({
              key: k.key,
              label: k.label,
              href: at({ kind: k.key, type: undefined }),
            })),
          ]}
          current={filter.type ? "type" : (filter.kind ?? "")}
        />
        <section className="g-card" aria-label="Events">
          <search>
            <form className="log-filter" method="get">
              {filter.kind ? <input type="hidden" name="kind" value={filter.kind} /> : null}
              <label className="g-field" htmlFor="user">
                <span className="field-label">Member</span>
                <input
                  className="g-input g-input--sm"
                  id="user"
                  name="user"
                  type="search"
                  defaultValue={userQuery}
                  placeholder="Name or ID"
                  maxLength={32}
                />
              </label>
              <label className="g-field" htmlFor="did">
                <span className="field-label">Their part</span>
                <select
                  className="g-input g-input--sm"
                  id="did"
                  name="did"
                  defaultValue={filter.did ?? ""}
                >
                  <option value="">Any</option>
                  <option value="1">Did it</option>
                </select>
              </label>
              <label className="g-field" htmlFor="type">
                <span className="field-label">Event</span>
                <select
                  className="g-input g-input--sm"
                  id="type"
                  name="type"
                  defaultValue={filter.type ?? ""}
                >
                  <option value="">Any</option>
                  {Object.entries(ledgerTypeLabels)
                    .filter(([t]) => !filter.kind || kindOf(t) === filter.kind)
                    .map(([value, label]) => (
                      <option key={value} value={value}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="g-field" htmlFor="channel">
                <span className="field-label">Channel</span>
                <select
                  className="g-input g-input--sm"
                  id="channel"
                  name="channel"
                  defaultValue={filter.channel ?? ""}
                >
                  <option value="">Any</option>
                  {channels.map((c) => (
                    <option key={c.id} value={c.id}>
                      #{c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="g-field" htmlFor="from">
                <span className="field-label">From</span>
                <input
                  className="g-input g-input--sm"
                  id="from"
                  name="from"
                  type="date"
                  defaultValue={filter.from}
                />
              </label>
              <label className="g-field" htmlFor="to">
                <span className="field-label">To</span>
                <input
                  className="g-input g-input--sm"
                  id="to"
                  name="to"
                  type="date"
                  defaultValue={filter.to}
                />
              </label>
              <div className="log-filter__go">
                <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                  Filter
                </button>
                {filtered ? (
                  <Link className="g-btn g-btn--ghost g-btn--sm" href={base}>
                    Clear
                  </Link>
                ) : null}
              </div>
            </form>
          </search>
          {events.length ? (
            <ListRows tags="wide">
              {events.map((e) => (
                <EventRow
                  key={e.id}
                  e={e}
                  base={base}
                  when={ago(e.createdAt, now)}
                  name={(id) => names.get(id) ?? id}
                  channel={
                    e.channelId
                      ? (channelName.get(e.channelId) ?? "A deleted or voice channel")
                      : null
                  }
                />
              ))}
            </ListRows>
          ) : (
            <EmptyState
              compact
              mark="log"
              title={filtered ? "No events match these filters" : "No events yet"}
              action={filtered ? { label: "Clear filters", href: base } : undefined}
            >
              {filtered
                ? `Try a wider date or another member. Events are kept ${settings.retentionDays} days.`
                : "Joins, leaves, bans, role and channel changes appear here as they happen."}
            </EmptyState>
          )}
        </section>
        {events.length === PAGE && last ? (
          <Link className="g-btn g-btn--secondary pager" href={at({ before: String(last.id) })}>
            Older events
          </Link>
        ) : null}
        <div className="split-2">
          <section className="g-card card-col" aria-labelledby="inviters-title">
            <h2 className="card-title" id="inviters-title">
              Top inviters <span className="count">30 days</span>
            </h2>
            {inviters.length ? (
              <ul className="feed">
                {inviters.map((i) => (
                  <li className="feed__item feed__item--pair" key={i.inviterId}>
                    <Link
                      className="feed__what"
                      href={`/servers/${guild.id}/ledger?user=${i.inviterId}`}
                    >
                      {i.inviterName ?? i.inviterId}
                    </Link>
                    <span className="feed__when">
                      {i.joins} {i.joins === 1 ? "join" : "joins"}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="feed__empty">Nobody's invite brought anyone in the last 30 days.</p>
            )}
          </section>
          {canExport ? (
            <section className="g-card card-col" aria-labelledby="export-title">
              <h2 className="card-title" id="export-title">
                Download
              </h2>
              <p className="g-help">
                What the list shows, with its filters, up to 20,000 events, as a spreadsheet.
              </p>
              <a className="g-btn g-btn--secondary" href={at({}, `${base}/export`)} download>
                Download CSV
              </a>
            </section>
          ) : (
            <ProUpsell guildId={guild.id}>
              Download the log as a spreadsheet, for whatever the filters show.
            </ProUpsell>
          )}
        </div>
      </TabPanel>
      <TabPanel id="setup" tabs={LOGS_TABS}>
        <SetupLayout index={false}>
          <AutoSaveCard
            {...saves}
            id="settings"
            title="Log settings"
            saveLabel="Save log settings"
            fields={["keepMessageText"]}
            footer={
              <SettingRows>
                <SettingRow
                  name="Log channel"
                  help="Each event also gets a line there."
                  value={
                    ledgerChannel
                      ? `#${ledgerChannel.name}`
                      : settings.channelId
                        ? "Deleted channel"
                        : "Dashboard only"
                  }
                  off={!ledgerChannel}
                  warn={
                    settings.channelId && channels.length && !ledgerChannel
                      ? "That channel was deleted, so nothing is posted. Pick another."
                      : null
                  }
                  control={
                    <EditSheet
                      {...saves}
                      id="log-channel-edit"
                      openFor="settings"
                      title="Log channel"
                      trigger={ledgerChannel ? "Edit" : "Pick a channel"}
                      triggerLabel={ledgerChannel ? "Edit the log channel" : undefined}
                      fields={["channelId"]}
                      saveLabel="Save channel"
                      narrow
                    >
                      <label className="g-field" htmlFor="channelId">
                        <span className="field-label">Post events in</span>
                        <ChannelSelect
                          name="channelId"
                          value={settings.channelId}
                          channels={channels}
                          none="Dashboard only"
                        />
                        <span className="g-help">Only staff should see it.</span>
                      </label>
                    </EditSheet>
                  }
                />
                <SettingRow
                  name="Keep events for"
                  help="Older events are removed automatically."
                  value={`${settings.retentionDays} days`}
                  control={
                    <EditSheet
                      {...saves}
                      id="retention-edit"
                      title="Keep events for"
                      trigger="Edit"
                      triggerLabel="Edit how long events are kept"
                      fields={["retentionDays"]}
                      saveLabel="Save"
                      narrow
                    >
                      <label className="g-field" htmlFor="retentionDays">
                        <span>Days</span>
                        <input
                          className="g-input"
                          id="retentionDays"
                          name="retentionDays"
                          type="number"
                          min={7}
                          max={365}
                          defaultValue={settings.retentionDays}
                        />
                        <RecValue
                          field="retentionDays"
                          value={30}
                          initial={settings.retentionDays}
                        />
                        <span className="g-help">
                          7 to 365. With fewer days, older events are deleted and can't come back.
                        </span>
                      </label>
                    </EditSheet>
                  }
                />
              </SettingRows>
            }
          >
            <SettingRows>
              <SettingRow
                name="Keep the text of deleted and edited messages"
                help="Lets moderators see what was removed or changed. Garrison only has the text of messages it saw since its last restart, and the text goes with the event when it expires."
                htmlFor="keep-text"
                control={
                  <RowSwitch
                    id="keep-text"
                    name="keepMessageText"
                    defaultChecked={settings.keepMessageText}
                  />
                }
              />
            </SettingRows>
          </AutoSaveCard>
        </SetupLayout>
      </TabPanel>
    </>
  );
}

const text = (v: unknown) => (typeof v === "string" && v ? v : null);

/** One event: what happened on the row, everything known about it in the popup. */
function EventRow({
  e,
  base,
  when,
  name,
  channel,
}: {
  e: LedgerEvent;
  base: string;
  when: string;
  name: (id: string) => string;
  channel: string | null;
}) {
  const label = ledgerTypeLabels[e.type] ?? e.type;
  const [reason, kept, was, now] = [e.data.reason, e.data.text, e.data.before, e.data.after].map(
    text,
  );
  const person = (id: string): ReactNode => <Link href={`${base}?user=${id}`}>{name(id)}</Link>;
  const facts: [string, ReactNode][] = [["Event", label]];
  if (e.actorId) facts.push(["Done by", person(e.actorId)]);
  if (e.targetId && e.targetId !== e.actorId)
    facts.push([e.type.startsWith("member_") ? "Member" : "Target", person(e.targetId)]);
  if (channel) facts.push(["Channel", channel]);
  if (reason) facts.push(["Reason", reason]);
  facts.push(["When", formatTime(e.createdAt)], ["Number", String(e.id)]);
  return (
    <li className="rec-row">
      <RecordSheet
        id={`event-${e.id}`}
        title={label}
        triggerLabel={`Open event: ${e.summary}`}
        row={
          <RowInside
            lead={<span className="g-badge g-badge--tag">{label}</span>}
            name={e.summary}
            detail={[
              e.actorId ? `by ${name(e.actorId)}` : null,
              channel,
              reason ?? kept ?? (was && now ? `${was} → ${now}` : null),
            ]
              .filter(Boolean)
              .join(" · ")}
            meta={when}
          />
        }
      >
        <p className="rec-words">{e.summary}</p>
        {kept ? <blockquote className="ledger-text">{kept}</blockquote> : null}
        {was && now ? (
          <>
            <blockquote className="ledger-text ledger-text--before">{was}</blockquote>
            <blockquote className="ledger-text">{now}</blockquote>
          </>
        ) : null}
        <RecordFacts facts={facts} />
      </RecordSheet>
    </li>
  );
}
