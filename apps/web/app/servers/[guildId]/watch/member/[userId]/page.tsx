import {
  getMemberRank,
  levelForXp,
  listCasesForTarget,
  listMemberNotes,
  NOTE_MAX,
} from "@garrison/db";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { type Case, CaseRow } from "@/components/CaseRow";
import { formatTime } from "@/components/format";
import { ListRow, ListRows, RowInside } from "@/components/ListRow";
import { MemberAvatar } from "@/components/MemberAvatar";
import { RecordFacts, RecordSheet } from "@/components/RecordSheet";
import { RequestsPanel } from "@/components/RequestsPanel";
import { getDb } from "@/lib/db";
import { fetchMemberCard, listGuildRoles } from "@/lib/discord";
import { readFlash } from "@/lib/flash";
import { requireGuildAccess } from "@/lib/session";
import { durationText } from "@/lib/settings-schema";
import { ago } from "../../../parley/when";
import { requestAction } from "../../../requests";
import { addNote, removeNote } from "../../actions";

export const metadata: Metadata = { title: "Member" };

const TIMEOUTS = [60, 600, 3600, 21_600, 86_400, 604_800, 2_419_200];

export default async function MemberPage({
  params,
  searchParams,
}: {
  params: Promise<{ guildId: string; userId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { guildId, userId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "watch");
  if (!/^\d{17,20}$/.test(userId)) notFound();
  const query = await searchParams;
  const db = await getDb();
  const [member, cases, rank, roles, notes, flash] = await Promise.all([
    fetchMemberCard(guild.id, userId).catch(() => null),
    listCasesForTarget(db, guild.id, userId, 25),
    getMemberRank(db, guild.id, userId),
    listGuildRoles(guild.id).catch(() => []),
    listMemberNotes(db, guild.id, userId),
    readFlash(),
  ]);
  // Someone Discord no longer knows can still have cases here: show those under their last name.
  const name = member?.name ?? cases[0]?.targetTag ?? rank?.username ?? null;
  if (!name) notFound();
  const here = Boolean(member?.joinedAt);
  const page = `watch/member/${userId}`;
  const isSelf = userId === session.userId;
  const memberRoles = roles.filter((r) => member?.roleIds.includes(r.id));
  const warnings = cases.filter((c) => c.action === "warn" && !c.revokedAt).length;
  const level = rank ? levelForXp(rank.xp) : null;

  const hidden = (action: string) => (
    <>
      <input type="hidden" name="guildId" value={guild.id} />
      <input type="hidden" name="page" value={page} />
      <input type="hidden" name="kind" value="mod_action" />
      <input type="hidden" name="userId" value={userId} />
      <input type="hidden" name="action" value={action} />
    </>
  );
  const reason = (id: string) => (
    <label className="g-field" htmlFor={id}>
      <span className="field-label">Reason</span>
      <input
        className="g-input"
        id={id}
        name="reason"
        maxLength={512}
        placeholder="Shown to them and in the log"
      />
    </label>
  );
  const now = Date.now();
  const when = (at: Date) => ago(at, now);
  const gone = here ? undefined : `${name} isn't in the server.`;

  // Everything on record about them, newest first: cases, staff notes and when they joined.
  type Entry =
    | { at: Date; kind: "case"; c: Case }
    | { at: Date; kind: "note"; n: (typeof notes)[number] }
    | { at: Date; kind: "joined" };
  const entries: Entry[] = [
    ...cases.map((c): Entry => ({ at: c.createdAt, kind: "case", c })),
    ...notes.map((n): Entry => ({ at: n.createdAt, kind: "note", n })),
    ...(member?.joinedAt ? [{ at: member.joinedAt, kind: "joined" } satisfies Entry] : []),
  ].sort((a, b) => b.at.getTime() - a.at.getTime());

  return (
    <>
      <div className="page-head">
        <div className="member-head">
          <MemberAvatar name={name} src={member?.avatar ?? null} size="lg" />
          <div>
            <h1>{name}</h1>
            <p className="mono">
              {member && member.username !== name ? `${member.username} · ` : ""}
              {userId}
              {member?.bot ? " · bot" : ""}
            </p>
          </div>
        </div>
        <Link
          className="g-btn g-btn--ghost"
          href={`/servers/${guild.id}/watch`}
          transitionTypes={["nav"]}
        >
          Back to Moderation
        </Link>
      </div>

      <RequestsPanel guildId={guild.id} kinds={["mod_action", "undo_case"]} query={query} />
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

      <section className="g-card card-col" aria-label="Profile">
        <dl className="profile-nums">
          <div>
            <dt>In this server</dt>
            <dd>
              {here && member?.joinedAt
                ? new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeZone: "UTC" }).format(
                    member.joinedAt,
                  )
                : "Not a member"}
            </dd>
            <dd className="g-help">
              {member?.timedOutUntil
                ? `Timed out until ${formatTime(member.timedOutUntil)}`
                : here
                  ? "The day they joined"
                  : "Only a ban is possible"}
            </dd>
          </div>
          <div>
            <dt>Active warnings</dt>
            <dd>{warnings}</dd>
            <dd className="g-help">
              {cases.length === 25 ? "In their latest 25 cases" : "Undone ones don't count"}
            </dd>
          </div>
          <div>
            <dt>Cases</dt>
            <dd>{cases.length === 25 ? "25+" : cases.length}</dd>
            <dd className="g-help">{cases[0] ? `Latest ${when(cases[0].createdAt)}` : "None"}</dd>
          </div>
          <div>
            <dt>Level</dt>
            <dd>{level ? level.level : "—"}</dd>
            <dd className="g-help">
              {rank ? `#${rank.position} · ${rank.xp.toLocaleString("en-US")} XP` : "No XP yet"}
            </dd>
          </div>
        </dl>
        {memberRoles.length ? (
          <div className="chip-row">
            {memberRoles.map((r) => (
              <span className="g-badge" key={r.id}>
                {r.name}
              </span>
            ))}
          </div>
        ) : null}
        {isSelf ? (
          <p className="g-help">This is you. Moderators can't act on themselves.</p>
        ) : (
          <div className="profile-acts">
            <RecordSheet
              id="warn"
              title={`Warn ${name}`}
              about="Counts toward the escalation ladder."
              button={{ label: "Warn", disabled: gone }}
              foot={
                <button type="submit" form="warn-form" className="g-btn g-btn--primary">
                  Warn {name}
                </button>
              }
            >
              <form id="warn-form" action={requestAction} className="sheet-form">
                {hidden("warn")}
                {reason("warn-reason")}
              </form>
            </RecordSheet>
            <RecordSheet
              id="timeout"
              title={`Time out ${name}`}
              about="They can read, but not talk or join voice."
              button={{ label: "Time out", disabled: gone }}
              foot={
                <button type="submit" form="timeout-form" className="g-btn g-btn--primary">
                  Time out {name}
                </button>
              }
            >
              <form id="timeout-form" action={requestAction} className="sheet-form">
                {hidden("timeout")}
                <label className="g-field" htmlFor="timeout-duration">
                  <span className="field-label">For</span>
                  <select
                    className="g-input"
                    id="timeout-duration"
                    name="duration"
                    defaultValue="3600"
                  >
                    {TIMEOUTS.map((s) => (
                      <option key={s} value={s}>
                        {durationText(s)}
                      </option>
                    ))}
                  </select>
                </label>
                {reason("timeout-reason")}
              </form>
            </RecordSheet>
            <RecordSheet
              id="kick"
              title={`Kick ${name}`}
              about="Removes them. They can rejoin with an invite."
              button={{ label: "Kick", disabled: gone }}
              foot={
                <button type="submit" form="kick-form" className="g-btn g-btn--danger">
                  Kick {name}
                </button>
              }
            >
              <form id="kick-form" action={requestAction} className="sheet-form">
                {hidden("kick")}
                {reason("kick-reason")}
              </form>
            </RecordSheet>
            <RecordSheet
              id="ban"
              title={`Ban ${name}`}
              about="Works whether or not they're in the server. Any ban can be undone from its case."
              button={{ label: "Ban" }}
              foot={
                <button type="submit" form="ban-form" className="g-btn g-btn--danger">
                  Ban {name}
                </button>
              }
            >
              <form id="ban-form" action={requestAction} className="sheet-form">
                {hidden("ban")}
                <label className="g-field" htmlFor="ban-length">
                  <span className="field-label">How long</span>
                  <select className="g-input" id="ban-length" name="banLength" defaultValue="0">
                    <option value="0">Permanent (until undone)</option>
                    <option value="3600">1 hour</option>
                    <option value="86400">1 day</option>
                    <option value="259200">3 days</option>
                    <option value="604800">1 week</option>
                    <option value="2592000">30 days</option>
                    <option value="7776000">90 days</option>
                  </select>
                </label>
                <label className="g-field" htmlFor="ban-delete">
                  <span className="field-label">Delete their recent messages</span>
                  <select className="g-input" id="ban-delete" name="deleteMessages">
                    <option value="0">Don't delete any</option>
                    <option value="3600">Last hour</option>
                    <option value="86400">Last 24 hours</option>
                    <option value="604800">Last 7 days</option>
                  </select>
                </label>
                {reason("ban-reason")}
              </form>
            </RecordSheet>
            <p className="g-help">
              Garrison acts in Discord as you and records a case. You need the matching Discord
              permission, such as Kick Members to kick.
            </p>
          </div>
        )}
      </section>

      <section className="g-card card-col" id="notes" aria-labelledby="timeline-title">
        <div className="card-head">
          <h2 className="card-title" id="timeline-title">
            Timeline
          </h2>
          <Link href={`/servers/${guild.id}/ledger?user=${userId}`} transitionTypes={["nav"]}>
            Their log events
          </Link>
        </div>
        <form action={addNote} className="note-add">
          <input type="hidden" name="guildId" value={guild.id} />
          <input type="hidden" name="userId" value={userId} />
          <label className="g-field" htmlFor="note-body">
            <span className="field-label">Add a staff note</span>
            <textarea
              className="g-input"
              id="note-body"
              name="body"
              rows={1}
              maxLength={NOTE_MAX}
              required
              placeholder="Only staff see it, here and with /note in Discord"
            />
          </label>
          <button type="submit" className="g-btn g-btn--secondary">
            Add note
          </button>
        </form>
        {entries.length ? (
          <ListRows tags="short">
            {entries.map((e) =>
              e.kind === "case" ? (
                <CaseRow
                  key={e.c.id}
                  c={e.c}
                  guildId={guild.id}
                  ago={when}
                  undoFrom={page}
                  onMember
                />
              ) : e.kind === "note" ? (
                <li key={`note-${e.n.id}`} className="rec-row">
                  <RecordSheet
                    id={`note-${e.n.id}`}
                    title="Staff note"
                    triggerLabel={`Open the note by ${e.n.authorName}`}
                    row={
                      <RowInside
                        lead={<span className="g-badge g-badge--tag">note</span>}
                        name={e.n.body}
                        detail={`by ${e.n.authorName}`}
                        meta={when(e.at)}
                      />
                    }
                    foot={
                      <button
                        type="submit"
                        form={`remove-note-${e.n.id}`}
                        className="g-btn g-btn--secondary"
                      >
                        Remove note
                      </button>
                    }
                  >
                    <p className="rec-words">{e.n.body}</p>
                    <RecordFacts
                      facts={[
                        ["By", e.n.authorName],
                        ["When", formatTime(e.at)],
                      ]}
                    />
                    <form id={`remove-note-${e.n.id}`} action={removeNote}>
                      <input type="hidden" name="guildId" value={guild.id} />
                      <input type="hidden" name="userId" value={userId} />
                      <input type="hidden" name="noteId" value={e.n.id} />
                    </form>
                  </RecordSheet>
                </li>
              ) : (
                <ListRow
                  key="joined"
                  lead={<span className="g-badge g-badge--tag">joined</span>}
                  name="Joined the server"
                  detail={formatTime(e.at)}
                  meta={when(e.at)}
                />
              ),
            )}
          </ListRows>
        ) : (
          <p className="g-help">No cases and no notes. A clean record.</p>
        )}
      </section>
    </>
  );
}
