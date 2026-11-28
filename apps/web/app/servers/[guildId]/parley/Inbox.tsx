import {
  allows,
  cleanQuery,
  getTicketByNumber,
  getTicketConfig,
  listDashboardActions,
  listTicketMessages,
  listTicketNotes,
  listTickets,
  listTicketTopics,
  type ResolvedAccess,
  TICKET_LIMITS,
  type Ticket,
  type TicketView,
  ticketQueueCounts,
  waitingOn,
} from "@garrison/db";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AutoRefresh } from "@/components/AutoRefresh";
import { AutoSubmitSelect } from "@/components/AutoSubmitSelect";
import { formatTime, plainMentions } from "@/components/format";
import { LiveRefresh } from "@/components/LiveRefresh";
import { REQUEST_ERRORS } from "@/components/RequestsPanel";
import { getDb } from "@/lib/db";
import { readFlash } from "@/lib/flash";
import { requestAction } from "../requests";
import { addNote } from "./actions";
import { ago } from "./when";

/**
 * The ticket inbox: every ticket on the left, grouped by who it waits on, and the one you
 * picked on the right with its whole conversation, its actions and a reply box. Each ticket
 * has its own address (/parley/42), so a request sent from it comes back to it.
 */

const TABS: { key: TicketView; label: string }[] = [
  { key: "open", label: "Open" },
  { key: "mine", label: "Mine" },
  { key: "unclaimed", label: "Unclaimed" },
  { key: "closed", label: "Closed" },
  { key: "all", label: "All" },
];
const isTab = (v: unknown): v is TicketView => TABS.some((t) => t.key === v);

/** The old queue's filters still open the right list. */
const OLD_VIEWS: Record<string, TicketView> = { staff: "open", member: "open", hold: "open" };

const GROUPS = [
  { key: "staff", label: "Waiting on your team" },
  { key: "member", label: "Waiting on the member" },
  { key: "hold", label: "On hold" },
] as const;

/** Only files Discord hosts are linked: the transcript never links anywhere else. */
const DISCORD_CDN = /^https:\/\/(cdn\.discordapp\.com|media\.discordapp\.net)\//;

export const ticketRef = (n: number) => `#${String(n).padStart(4, "0")}`;

/** "Waiting on your team, claimed by Sam" and the like, for a row or the ticket's head. */
export function ticketState(t: Ticket) {
  const waits = waitingOn(t);
  const claim = t.claimedName ? `, claimed by ${t.claimedName}` : "";
  if (waits === "hold") return { waits, text: `On hold${t.holdReason ? `: ${t.holdReason}` : ""}` };
  if (waits === "closed")
    return { waits, text: `Closed${t.closedByName ? ` by ${t.closedByName}` : ""}` };
  return {
    waits,
    text: `${waits === "staff" ? "Waiting on your team" : "Waiting on the member"}${claim}`,
  };
}

/** Two letters for an avatar plate, and one of four tones that stays the same per person. */
function initials(name: string) {
  const words = name.match(/[\p{L}\p{N}]+/gu) ?? ["?"];
  const two =
    words.length > 1
      ? `${words[0]?.[0] ?? ""}${words[1]?.[0] ?? ""}`
      : (words[0] ?? "?").slice(0, 2);
  return two.toUpperCase();
}
function tone(key: string) {
  let h = 0;
  for (const c of key) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h % 4;
}
function Plate({ name, id, app }: { name: string; id: string; app?: boolean }) {
  return (
    <span className={`chat__plate chat__plate--${app ? "app" : tone(id)}`} aria-hidden="true">
      {app ? "G" : initials(name)}
    </span>
  );
}

type Pending = { id: string; content: string; by: string; at: Date; failed: string | null };

export async function TicketInbox({
  guildId,
  query,
  selected,
  userId,
  access,
  tz,
  showFlash = true,
}: {
  guildId: string;
  query: Record<string, string | string[] | undefined>;
  /** The ticket number open on the right, or null for none. */
  selected: number | null;
  userId: string;
  /** The viewer's access (null: a manager). Without Edit, the inbox is read-only. */
  access: ResolvedAccess | null;
  tz: string;
  /** Off where the page around it already shows the flash and request errors. */
  showFlash?: boolean;
}) {
  const db = await getDb();
  const asked = typeof query.view === "string" ? (OLD_VIEWS[query.view] ?? query.view) : "open";
  const view: TicketView = isTab(asked) ? asked : "open";
  const q = cleanQuery(query.q);
  const [topics, config] = await Promise.all([
    listTicketTopics(db, guildId),
    getTicketConfig(db, guildId),
  ]);
  // Ticket types: every topic tickets were opened under, and every topic set up now.
  const types = new Map(topics.map((t) => [t.id, t.label]));
  for (const p of config.panels) for (const t of p.topics) types.set(t.id, t.label);
  const topic = typeof query.topic === "string" && types.has(query.topic) ? query.topic : null;

  const [counts, list, ticket, actions, flash] = await Promise.all([
    ticketQueueCounts(db, guildId, { userId, topicId: topic }),
    listTickets(db, guildId, { view: q ? "all" : view, q, topicId: topic, userId, limit: 100 }),
    selected === null ? Promise.resolve(null) : getTicketByNumber(db, guildId, selected),
    listDashboardActions(db, guildId, 40),
    showFlash ? readFlash() : Promise.resolve(null),
  ]);
  if (selected !== null && !ticket) notFound();
  const [lines, notes] = ticket
    ? await Promise.all([listTicketMessages(db, ticket.id), listTicketNotes(db, ticket.id)])
    : [[], []];

  const canAct = access === null || allows(access, "parley", "edit");
  const base = `/servers/${guildId}/parley`;
  // Keep the list's filters when moving between tickets.
  const keep = new URLSearchParams();
  if (view !== "open") keep.set("view", view);
  if (q) keep.set("q", q);
  if (topic) keep.set("topic", topic);
  const suffix = keep.size ? `?${keep}` : "";
  const hrefFor = (n: number) => `${base}/${n}${suffix}`;
  const tabHref = (v: TicketView) => {
    const p = new URLSearchParams();
    if (v !== "open") p.set("view", v);
    if (topic) p.set("topic", topic);
    return `${selected === null ? base : `${base}/${selected}`}${p.size ? `?${p}` : ""}`;
  };
  const countFor: Partial<Record<TicketView, number>> = {
    open: counts.open,
    mine: counts.mine,
    unclaimed: counts.unclaimed,
  };

  // The open list groups by who each ticket waits on; the longest wait for staff comes first.
  const grouped = !q && view === "open";
  const last = (t: Ticket) => (t.lastMessageAt ?? t.openedAt).getTime();
  const groups = grouped
    ? GROUPS.map((g) => ({
        ...g,
        items: list
          .filter((t) => waitingOn(t) === g.key)
          .sort((a, b) => (g.key === "staff" ? last(a) - last(b) : last(b) - last(a))),
      })).filter((g) => g.items.length)
    : [
        {
          key: "list",
          label: q ? `Matching “${q}”` : (TABS.find((t) => t.key === view)?.label ?? ""),
          items: list,
        },
      ];

  // This ticket's requests: replies still on their way (or refused), and the latest action.
  const mineTo = (a: (typeof actions)[number]) =>
    ticket !== null &&
    typeof a.payload === "object" &&
    a.payload !== null &&
    (a.payload as { ticketId?: unknown }).ticketId === ticket.id;
  const recent = (a: (typeof actions)[number]) => Date.now() - a.createdAt.getTime() < 5 * 60_000;
  const pending: Pending[] = actions
    .filter((a) => a.kind === "ticket_reply" && mineTo(a))
    .filter(
      (a) =>
        a.status === "pending" || a.status === "running" || (a.status === "failed" && recent(a)),
    )
    .map((a) => ({
      id: a.id,
      content: String((a.payload as { content?: unknown }).content ?? ""),
      by: a.requestedByName,
      at: a.createdAt,
      failed: a.status === "failed" ? (a.message ?? "Not sent.") : null,
    }))
    .reverse();
  const action = actions.find((a) => a.kind === "ticket_action" && mineTo(a) && recent(a));
  const working = actions.some(
    (a) =>
      (a.kind === "ticket_action" || a.kind === "ticket_reply" || a.kind === "ticket_bulk") &&
      (a.status === "pending" || a.status === "running"),
  );
  const error =
    showFlash && typeof query.error === "string" ? REQUEST_ERRORS[query.error] : undefined;

  return (
    <div className="inbox-wrap">
      {working ? <AutoRefresh /> : <LiveRefresh every={20_000} only=".inbox-wrap" />}
      <div className="inbox-bar">
        <nav className="seg" aria-label="Which tickets">
          {TABS.map((t) => (
            <Link
              key={t.key}
              className="seg__item"
              href={tabHref(t.key)}
              aria-current={!q && view === t.key ? "page" : undefined}
            >
              {t.label}
              {countFor[t.key] ? <span className="seg__count">{countFor[t.key]}</span> : null}
            </Link>
          ))}
        </nav>
        <search className="inbox-bar__search">
          <form method="get" action={selected === null ? base : `${base}/${selected}`}>
            {view !== "open" ? <input type="hidden" name="view" value={view} /> : null}
            {topic ? <input type="hidden" name="topic" value={topic} /> : null}
            <label className="sr-only" htmlFor="ticket-q">
              Search tickets and messages
            </label>
            <input
              className="g-input g-input--sm"
              id="ticket-q"
              name="q"
              type="search"
              defaultValue={q ?? ""}
              placeholder="Search tickets and messages"
              maxLength={64}
            />
          </form>
        </search>
        <form
          method="get"
          className="inbox-bar__type"
          action={selected === null ? base : `${base}/${selected}`}
        >
          {view !== "open" ? <input type="hidden" name="view" value={view} /> : null}
          {q ? <input type="hidden" name="q" value={q} /> : null}
          <label className="sr-only" htmlFor="ticket-topic">
            Ticket type
          </label>
          <AutoSubmitSelect
            className="g-input g-input--sm"
            id="ticket-topic"
            name="topic"
            defaultValue={topic ?? ""}
          >
            <option value="">All ticket types</option>
            {[...types].map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </AutoSubmitSelect>
          <noscript>
            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
              Filter
            </button>
          </noscript>
        </form>
        {canAct && list.some((t) => t.status === "open") ? (
          <label className="g-btn g-btn--secondary g-btn--sm inbox-bar__select">
            <input type="checkbox" id="select-mode" className="sr-only" />
            Select
          </label>
        ) : null}
      </div>

      {flash?.ok ? (
        <div className="notice notice--ok" role="status">
          {flash.ok}
        </div>
      ) : null}
      {flash?.error || error ? (
        <div className="notice" role="alert">
          {flash?.error ?? error}
        </div>
      ) : null}

      <div className={`inbox${ticket ? " inbox--picked" : ""}`}>
        <section className="inbox__list g-card" aria-label="Tickets">
          {list.length ? (
            groups.map((g) => (
              <div className="inbox__group" key={g.key}>
                <h2
                  className={`inbox__group-head${g.key === "staff" ? " inbox__group-head--hot" : ""}`}
                >
                  <span>{g.label}</span>
                  <span className="mono">{g.items.length}</span>
                </h2>
                <ul className="inbox__rows">
                  {g.items.map((t) => {
                    const state = ticketState(t);
                    const when = t.closedAt ?? t.lastMessageAt ?? t.openedAt;
                    return (
                      <li key={t.id} className="ticket-pick">
                        {canAct && t.status === "open" ? (
                          <input
                            type="checkbox"
                            form="bulk-tickets"
                            name="ticketId"
                            value={t.id}
                            aria-label={`Select ticket ${ticketRef(t.number)}`}
                          />
                        ) : null}
                        <Link
                          className={`trow trow--${state.waits}`}
                          href={hrefFor(t.number)}
                          aria-current={t.id === ticket?.id ? "page" : undefined}
                        >
                          <span className="tnum mono">{ticketRef(t.number)}</span>
                          <span className="trow__main">
                            <span className="trow__who">
                              {t.openerName}
                              {t.viaDm ? <span className="g-help"> · by DM</span> : null}
                            </span>
                            <span className="trow__topic">{t.topicLabel}</span>
                            <span className="trow__state">{state.text}</span>
                          </span>
                          <time className="trow__when" dateTime={when.toISOString()}>
                            {ago(when)}
                          </time>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))
          ) : (
            <p className="inbox__empty muted">
              {q
                ? "No ticket matches that."
                : view === "open"
                  ? config.panels.length
                    ? "Nothing open. Every ticket has been answered."
                    : "No tickets yet. Add a panel under Panels and post it where members can see it."
                  : view === "mine"
                    ? "You haven't claimed any open tickets."
                    : view === "closed"
                      ? "No closed tickets kept right now."
                      : "Nothing here."}
            </p>
          )}
          {canAct && list.some((t) => t.status === "open") ? (
            // Several at once: shows in Select mode once a ticket is ticked; asks before closing.
            <form id="bulk-tickets" action={requestAction} className="bulk-bar">
              <input type="hidden" name="guildId" value={guildId} />
              <input type="hidden" name="page" value="parley" />
              <input type="hidden" name="kind" value="ticket_bulk" />
              <span className="bulk-bar__count" aria-live="polite">
                selected, up to 10 at a time
              </span>
              <button
                type="submit"
                name="op"
                value="claim"
                className="g-btn g-btn--secondary g-btn--sm"
              >
                Claim them
              </button>
              <details className="confirm">
                <summary className="confirm__toggle g-btn g-btn--ghost g-btn--sm">
                  Close selected…
                </summary>
                <button
                  type="submit"
                  name="op"
                  value="close"
                  className="g-btn g-btn--danger g-btn--sm"
                >
                  Yes, close them
                </button>
              </details>
            </form>
          ) : null}
        </section>

        <div className="inbox__pane">
          {ticket ? (
            <TicketPane
              ticket={ticket}
              guildId={guildId}
              tz={tz}
              lines={lines}
              notes={notes}
              pending={pending}
              action={action ? { status: action.status, message: action.message } : null}
              canAct={canAct}
              back={`${base}${suffix}`}
              mine={ticket.claimedBy === userId}
            />
          ) : (
            <div className="g-card inbox__none">
              <p className="muted">
                {list.length
                  ? "Pick a ticket to read the conversation."
                  : "When a member opens a ticket, it shows up here."}
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TicketPane({
  ticket,
  guildId,
  tz,
  lines,
  notes,
  pending,
  action,
  canAct,
  back,
  mine,
}: {
  ticket: Ticket;
  guildId: string;
  tz: string;
  lines: Awaited<ReturnType<typeof listTicketMessages>>;
  notes: Awaited<ReturnType<typeof listTicketNotes>>;
  pending: Pending[];
  action: { status: string; message: string | null } | null;
  canAct: boolean;
  back: string;
  mine: boolean;
}) {
  const state = ticketState(ticket);
  const open = ticket.status === "open";
  const page = `parley/${ticket.number}`;
  const when = (d: Date) => formatTime(d, tz);
  const hidden = (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="page" value={page} />
      <input type="hidden" name="ticketId" value={ticket.id} />
    </>
  );
  const lastAt = ticket.lastMessageAt ?? ticket.openedAt;
  // One conversation: messages, Garrison's own lines and staff notes, in the order they happened.
  type Item =
    | { kind: "line"; at: Date; line: (typeof lines)[number] }
    | { kind: "note"; at: Date; note: (typeof notes)[number] };
  const items: Item[] = [
    ...lines.map((line) => ({ kind: "line" as const, at: line.createdAt, line })),
    ...notes.map((note) => ({ kind: "note" as const, at: note.createdAt, note })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());

  return (
    <>
      <Link className="inbox__back g-btn g-btn--ghost g-btn--sm" href={back}>
        ← All tickets
      </Link>
      <section className="g-card tpane-head" aria-labelledby="ticket-title">
        <div className="tpane-head__top">
          <span className="tchip mono">{ticketRef(ticket.number)}</span>
          <div className="tpane-head__title">
            <h2 id="ticket-title">{ticket.topicLabel}</h2>
            <span className={`tpane-head__state tstate--${state.waits}`}>{state.text}</span>
          </div>
        </div>
        <div className="tpane-actions">
          {open && !ticket.channelGone ? (
            <a
              className="g-btn g-btn--secondary g-btn--sm"
              href={`https://discord.com/channels/${guildId}/${ticket.channelId}`}
              target="_blank"
              rel="noreferrer noopener"
            >
              Open in Discord ↗
            </a>
          ) : null}
          {canAct && open && !mine ? (
            <form action={requestAction}>
              {hidden}
              <input type="hidden" name="kind" value="ticket_action" />
              <input type="hidden" name="op" value="claim" />
              <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                {ticket.claimedBy ? "Take over" : "Claim"}
              </button>
            </form>
          ) : null}
          {canAct && open ? (
            ticket.heldAt ? (
              <form action={requestAction}>
                {hidden}
                <input type="hidden" name="kind" value="ticket_action" />
                <input type="hidden" name="op" value="resume" />
                <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                  Take off hold
                </button>
              </form>
            ) : (
              <details className="pop">
                <summary className="g-btn g-btn--secondary g-btn--sm">Hold</summary>
                <form action={requestAction} className="pop__body card-col">
                  {hidden}
                  <input type="hidden" name="kind" value="ticket_action" />
                  <input type="hidden" name="op" value="hold" />
                  <label className="g-field" htmlFor="hold-reason">
                    <span>Waiting on (optional)</span>
                    <input
                      className="g-input"
                      id="hold-reason"
                      name="reason"
                      maxLength={TICKET_LIMITS.holdReason}
                      placeholder="Payment provider"
                    />
                  </label>
                  <button type="submit" className="g-btn g-btn--primary g-btn--sm">
                    Put on hold
                  </button>
                  <span className="g-help">
                    It leaves Waiting on your team. The member writing again takes it off hold.
                  </span>
                </form>
              </details>
            )
          ) : null}
          {canAct && open ? (
            <details className="pop">
              <summary className="g-btn g-btn--secondary g-btn--sm">Close ticket</summary>
              <form action={requestAction} className="pop__body card-col">
                {hidden}
                <input type="hidden" name="kind" value="ticket_action" />
                <input type="hidden" name="op" value="close" />
                <label className="g-field" htmlFor="close-reason">
                  <span>Reason (optional)</span>
                  <input
                    className="g-input"
                    id="close-reason"
                    name="reason"
                    maxLength={TICKET_LIMITS.reason}
                    placeholder="Kept with the transcript"
                  />
                </label>
                <button type="submit" className="g-btn g-btn--danger g-btn--sm">
                  Close ticket
                </button>
                <span className="g-help">
                  Garrison deletes the channel 10 seconds later. The transcript stays here.
                </span>
              </form>
            </details>
          ) : null}
          {canAct && !open ? (
            <form action={requestAction}>
              {hidden}
              <input type="hidden" name="kind" value="ticket_action" />
              <input type="hidden" name="op" value="reopen" />
              <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                Reopen
              </button>
            </form>
          ) : null}
          <a
            className="g-btn g-btn--ghost g-btn--sm"
            href={`/servers/${guildId}/parley/${ticket.number}/transcript`}
            download
          >
            Download
          </a>
        </div>
        {action ? (
          <p
            id="requests"
            className={`tpane-head__note${action.status === "failed" ? " tpane-head__note--bad" : ""}`}
            role="status"
          >
            {action.status === "pending" || action.status === "running"
              ? "Garrison is doing that in Discord…"
              : (action.message ?? (action.status === "done" ? "Done." : "That didn't work."))}
          </p>
        ) : null}
        <dl className="tfacts">
          <div>
            <dt>Opened by</dt>
            <dd>
              {ticket.openerName}
              {ticket.viaDm ? " (by DM)" : ""}
            </dd>
          </div>
          <div>
            <dt>Opened</dt>
            <dd title={when(ticket.openedAt)}>{ago(ticket.openedAt)}</dd>
          </div>
          <div>
            <dt>Claimed by</dt>
            <dd className={ticket.claimedName ? undefined : "muted"}>
              {ticket.claimedName ?? "Nobody"}
            </dd>
          </div>
          <div>
            <dt>{open ? "Last message" : "Closed"}</dt>
            <dd title={when(ticket.closedAt ?? lastAt)}>{ago(ticket.closedAt ?? lastAt)}</dd>
          </div>
          {ticket.rating ? (
            <div>
              <dt>Rating</dt>
              <dd title={ticket.ratingComment ?? undefined}>
                <span className="stars" role="img" aria-label={`${ticket.rating} out of 5`}>
                  {"★".repeat(ticket.rating)}
                  <span className="stars__off">{"★".repeat(5 - ticket.rating)}</span>
                </span>
              </dd>
            </div>
          ) : null}
          {ticket.closeReason ? (
            <div className="tfacts__wide">
              <dt>Close reason</dt>
              <dd>{ticket.closeReason}</dd>
            </div>
          ) : null}
          {ticket.ratingComment ? (
            <div className="tfacts__wide">
              <dt>{ticket.openerName}'s comment</dt>
              <dd>{ticket.ratingComment}</dd>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="g-card chat" aria-label="Conversation">
        <ol className="chat__list">
          <li className="chat__msg">
            <Plate name="Garrison" id="app" app />
            <div className="chat__body">
              <div className="chat__meta">
                <span className="chat__author">Garrison</span>
                <span className="g-badge g-badge--intel chat__app">App</span>
                <time dateTime={ticket.openedAt.toISOString()}>{when(ticket.openedAt)}</time>
              </div>
              <div className="chat__card">
                <p className="chat__card-title">
                  {ticket.topicLabel} · Ticket {ticketRef(ticket.number)}
                </p>
                <p>
                  Opened by {ticket.openerName}. Someone from the team will be with them shortly.
                </p>
                {ticket.answers.length ? (
                  <dl>
                    {ticket.answers.map((a) => (
                      <div key={a.question}>
                        <dt>{a.question}</dt>
                        <dd>{a.answer}</dd>
                      </div>
                    ))}
                  </dl>
                ) : null}
              </div>
            </div>
          </li>
          {items.map((item) =>
            item.kind === "note" ? (
              <li className="chat__msg chat__msg--note" key={`n${item.note.id}`}>
                <Plate name={item.note.authorName} id={item.note.authorId} />
                <div className="chat__body">
                  <div className="chat__meta">
                    <span className="chat__author">{item.note.authorName}</span>
                    <span className="g-badge g-badge--caution">Private note</span>
                    <time dateTime={item.at.toISOString()}>{when(item.at)}</time>
                  </div>
                  <p className="chat__text">{item.note.body}</p>
                </div>
              </li>
            ) : item.line.kind === "event" ? (
              <li className="chat__event" key={`l${item.line.id}`}>
                <span>{plainMentions(item.line.content)}</span>
                <time dateTime={item.at.toISOString()}>{when(item.at)}</time>
              </li>
            ) : (
              <li
                className={`chat__msg${item.line.deletedAt ? " chat__msg--deleted" : ""}`}
                key={`l${item.line.id}`}
              >
                <Plate
                  name={item.line.authorName}
                  id={item.line.authorId ?? item.line.authorName}
                />
                <div className="chat__body">
                  <div className="chat__meta">
                    <span className="chat__author">{item.line.authorName}</span>
                    {item.line.staff ? <span className="g-badge g-badge--go">Staff</span> : null}
                    <time dateTime={item.at.toISOString()}>{when(item.at)}</time>
                    {item.line.editedAt ? <span className="g-help">edited</span> : null}
                    {item.line.deletedAt ? (
                      <span className="g-help">deleted in Discord</span>
                    ) : null}
                  </div>
                  {item.line.content ? (
                    <p className="chat__text">{plainMentions(item.line.content)}</p>
                  ) : null}
                  {item.line.attachments.length ? (
                    <ul className="chat__files">
                      {item.line.attachments.map((a) => (
                        <li key={a.url}>
                          {DISCORD_CDN.test(a.url) ? (
                            <a href={a.url} rel="noreferrer noopener" target="_blank">
                              {a.name}
                            </a>
                          ) : (
                            a.name
                          )}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </div>
              </li>
            ),
          )}
          {pending.map((p) => (
            <li
              className={`chat__msg chat__msg--pending${p.failed ? " chat__msg--failed" : ""}`}
              key={p.id}
            >
              <Plate name={p.by} id={p.by} />
              <div className="chat__body">
                <div className="chat__meta">
                  <span className="chat__author">{p.by}</span>
                  <span className={`g-badge ${p.failed ? "g-badge--alert" : "g-badge--off"}`}>
                    {p.failed ? "Not sent" : "Sending…"}
                  </span>
                </div>
                <p className="chat__text">{p.content}</p>
                {p.failed ? <p className="g-help g-help--warn">{p.failed}</p> : null}
              </div>
            </li>
          ))}
        </ol>
        {lines.some((m) => m.attachments.length) ? (
          <p className="g-help">Discord's file links expire after a while; open them soon.</p>
        ) : null}
        {ticket.expiresAt ? (
          <p className="g-help">
            Kept until {when(ticket.expiresAt)}, then removed with its transcript.
          </p>
        ) : null}
      </section>

      {canAct ? (
        <section className="g-card composer" id="notes" aria-label="Write">
          <div className="composer__modes" role="radiogroup" aria-label="Write a">
            {open ? (
              <label className="composer__mode">
                <input type="radio" name="compose-mode" value="reply" defaultChecked />
                Reply
              </label>
            ) : null}
            <label className="composer__mode">
              <input type="radio" name="compose-mode" value="note" defaultChecked={!open} />
              Private note
            </label>
          </div>
          {open ? (
            <form action={requestAction} className="composer__form composer__form--reply">
              {hidden}
              <input type="hidden" name="kind" value="ticket_reply" />
              <label className="sr-only" htmlFor="reply-body">
                Reply to {ticket.openerName}
              </label>
              <textarea
                className="g-input"
                id="reply-body"
                name="content"
                rows={3}
                maxLength={TICKET_LIMITS.reply}
                placeholder={`Reply to ${ticket.openerName}…`}
                required
              />
              <div className="composer__foot">
                <span className="g-help">
                  {ticket.viaDm
                    ? `Sent to ${ticket.openerName}'s DMs and the ticket channel, under your name.`
                    : "Posted in the ticket's channel under your name and avatar."}
                </span>
                <button type="submit" className="g-btn g-btn--primary g-btn--sm">
                  Send reply
                </button>
              </div>
            </form>
          ) : null}
          <form action={addNote} className="composer__form composer__form--note">
            <input type="hidden" name="guildId" value={guildId} />
            <input type="hidden" name="number" value={ticket.number} />
            <label className="sr-only" htmlFor="note-body">
              Private note
            </label>
            <textarea
              className="g-input"
              id="note-body"
              name="body"
              rows={3}
              maxLength={TICKET_LIMITS.note}
              placeholder="Only staff on the dashboard see notes, never the member."
              required
            />
            <div className="composer__foot">
              <span className="g-help">Kept with the ticket, never posted in Discord.</span>
              <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                Add note
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </>
  );
}
