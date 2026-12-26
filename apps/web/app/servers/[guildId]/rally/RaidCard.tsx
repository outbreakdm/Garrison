import {
  AVAILABILITY_LABELS,
  type Availability,
  capacity,
  type OpsEvent,
  type OpsSignup,
  type RosterCharacter,
} from "@garrison/db";
import Link from "next/link";
import type { ReactNode } from "react";
import { untilText } from "@/components/DurationBar";
import { formatTime } from "@/components/format";
import { RecordSheet } from "@/components/RecordSheet";
import { requestAction } from "../requests";
import { AnswerForm } from "./AnswerForm";
import { requestCallSignups, requestMoveSignup } from "./actions";
import { SeatLine } from "./Seats";

const part = (d: Date, timeZone: string, o: Intl.DateTimeFormatOptions) => {
  try {
    return new Intl.DateTimeFormat("en-US", { ...o, timeZone }).format(d);
  } catch {
    return new Intl.DateTimeFormat("en-US", { ...o, timeZone: "UTC" }).format(d);
  }
};

/** The day it's on, as a calendar leaf: what you look for first in a list of raids. */
export function DayLeaf({ at, timeZone }: { at: Date; timeZone: string }) {
  return (
    <time className="day-leaf" dateTime={at.toISOString()}>
      <span className="day-leaf__month">{part(at, timeZone, { month: "short" })}</span>
      <span className="day-leaf__day">{part(at, timeZone, { day: "numeric" })}</span>
      <span className="day-leaf__week">{part(at, timeZone, { weekday: "short" })}</span>
    </time>
  );
}

/**
 * A raid on the Raids tab: its day, its roster filling up role by role, and your own signup.
 * Everything about running it (who's who, the bench, a call for signups, canceling) is a press
 * away in its popup, so a week of raids fits on a screen.
 */
export function RaidCard({
  guildId,
  raid,
  signups,
  waiting,
  teamName,
  me,
  myCharacters,
  nameOf,
}: {
  guildId: string;
  raid: OpsEvent;
  signups: OpsSignup[];
  /** Who on the raid's team hasn't answered. */
  waiting: string[];
  teamName: string | null;
  me: string;
  myCharacters: RosterCharacter[];
  nameOf: (id: string) => string;
}) {
  const organized = raid.style === "organized";
  const counts = (s: OpsSignup) =>
    organized ? s.availability === "coming" || s.availability === "late" : !s.bench;
  const listed = signups.filter((s) => (organized ? s.availability !== "cant" : !s.bench));
  const bench = organized ? [] : signups.filter((s) => s.bench);
  const cant = organized ? signups.filter((s) => s.availability === "cant") : [];
  const roles = raid.slots.map((g) => {
    const people = listed
      .filter((s) => s.role === g.name)
      .sort((a, b) => Number(counts(b)) - Number(counts(a)));
    return { ...g, people, taken: people.filter(counts).length };
  });
  const short = roles.reduce((n, r) => n + Math.max(0, r.count - r.taken), 0);
  const taken = signups.filter(counts).length;
  const mine = signups.find((s) => s.userId === me);
  const openRole = roles.find((r) => r.taken < r.count)?.name;
  const who = (s: OpsSignup) => (s.userId === me ? "You" : nameOf(s.userId));
  const hidden = (kind: string, key = "eventId") => (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="page" value="rally" />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name={key} value={raid.id} />
    </>
  );
  const left = raid.startsAt.getTime() - Date.now();
  const time = part(raid.startsAt, raid.timezone, {
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });
  const state = (
    <span className={`g-badge ${short ? "g-badge--caution" : "g-badge--go"}`}>
      {short ? `${short} short` : "Ready"}
    </span>
  );
  const facts: ReactNode[] = [
    time,
    left > 0 ? untilText(left) : "started",
    ...(raid.repeatWeekly ? ["weekly"] : []),
    ...(teamName ? [teamName] : []),
  ];

  return (
    <article className="g-card raid" aria-label={raid.title}>
      <div className="raid__head">
        <DayLeaf at={raid.startsAt} timeZone={raid.timezone} />
        <div className="raid__what">
          <h3 className="raid__title">{raid.title}</h3>
          <p className="raid__facts">{facts.join(" · ")}</p>
          {raid.note ? <p className="raid__note">{raid.note}</p> : null}
        </div>
        {state}
      </div>
      <ul className="seat-lines">
        {roles.map((r) => (
          <SeatLine
            key={r.name}
            name={r.name}
            count={r.count}
            taken={r.taken}
            people={r.people.map((s) => ({
              id: s.userId,
              name: nameOf(s.userId),
              you: s.userId === me,
              soft: s.availability === "tentative" || s.availability === "late",
            }))}
          />
        ))}
      </ul>
      <div className="raid__you">
        {organized ? (
          <AnswerForm
            action={requestAction}
            hidden={hidden("raid_answer")}
            raid={raid}
            mine={mine}
            characters={myCharacters}
          />
        ) : mine ? (
          <form action={requestAction} className="act-row">
            {hidden("raid_withdraw")}
            <span className="you-line">
              {mine.bench ? "You're on the bench" : "You're in"} as {mine.role}
              {mine.spec ? `, ${mine.spec}` : ""}
            </span>
            <button type="submit" className="g-btn g-btn--ghost">
              Withdraw
            </button>
          </form>
        ) : (
          <form action={requestAction} className="act-row">
            {hidden("raid_signup")}
            <select
              className="g-input g-input--sm"
              name="role"
              aria-label={`Your role in ${raid.title}`}
              defaultValue={openRole ?? raid.slots[0]?.name}
            >
              {raid.slots.map((g) => (
                <option key={g.name} value={g.name}>
                  {g.name}
                </option>
              ))}
            </select>
            <input
              className="g-input g-input--sm"
              name="spec"
              maxLength={20}
              placeholder="Class or spec"
              aria-label="Class or spec, optional"
            />
            <button type="submit" className="g-btn g-btn--secondary">
              Sign up
            </button>
          </form>
        )}
      </div>
      <div className="raid__foot">
        <span className="raid__count">
          {taken} of {capacity(raid.slots)} {organized ? "coming" : "signed up"}
          {bench.length ? ` · ${bench.length} on the bench` : ""}
          {waiting.length ? ` · ${waiting.length} no reply` : ""}
        </span>
        <RecordSheet
          id={`raid-${raid.id}`}
          openFor={`raid-${raid.id}`}
          title={raid.title}
          about={formatTime(raid.startsAt, raid.timezone)}
          button={{ label: "Open", small: true }}
          triggerLabel={`Open ${raid.title}`}
          wide
          foot={
            <>
              <details className="confirm raid__cancel">
                <summary className="confirm__toggle g-btn g-btn--ghost">Cancel raid…</summary>
                <form action={requestAction}>
                  {hidden("cancel_raid", "id")}
                  <button type="submit" className="g-btn g-btn--danger">
                    Yes, cancel {raid.title}
                  </button>
                </form>
              </details>
              {!organized && short ? (
                <form action={requestCallSignups}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="eventId" value={raid.id} />
                  <button type="submit" className="g-btn g-btn--secondary">
                    Call for signups
                  </button>
                </form>
              ) : null}
              {organized ? (
                <Link
                  className="g-btn g-btn--primary"
                  href={`/servers/${guildId}/rally/lineup/${raid.id}`}
                >
                  {raid.lineupPostedAt ? "Edit the lineup" : "Pick the lineup"}
                </Link>
              ) : null}
            </>
          }
        >
          {raid.note ? <p className="rec-words">{raid.note}</p> : null}
          <div className="roster">
            {roles.map((r) => (
              <div className="roster__col" key={r.name}>
                <div className="roster__head">
                  <span className="field-label">{r.name}</span>
                  <span className={`mono ${r.taken >= r.count ? "tone-go" : ""}`}>
                    {r.taken} / {r.count}
                  </span>
                </div>
                {r.people.map((s) => (
                  <div
                    className={`roster__slot ${s.userId === me ? "roster__slot--you" : ""}`}
                    key={s.userId}
                  >
                    <span>
                      {who(s)}
                      {s.availability && s.availability !== "coming" ? (
                        <span className="muted">
                          {" "}
                          · {AVAILABILITY_LABELS[s.availability as Availability].toLowerCase()}
                        </span>
                      ) : null}
                    </span>
                    {s.spec ? <span className="muted">{s.spec}</span> : null}
                  </div>
                ))}
                {r.count > r.taken ? (
                  <div className="roster__slot roster__slot--open">{r.count - r.taken} open</div>
                ) : null}
              </div>
            ))}
          </div>
          {bench.length ? (
            <section className="raid__bench" aria-label="Bench">
              <span className="field-label">Bench · {bench.length}</span>
              {bench.map((b) => (
                <form action={requestMoveSignup} className="bench-row" key={b.userId}>
                  <input type="hidden" name="guildId" value={guildId} />
                  <input type="hidden" name="eventId" value={raid.id} />
                  <input type="hidden" name="userId" value={b.userId} />
                  <span>
                    {who(b)}{" "}
                    <span className="muted">
                      {b.role}
                      {b.spec ? ` · ${b.spec}` : ""}
                    </span>
                  </span>
                  <select
                    className="g-input g-input--sm"
                    name="role"
                    aria-label={`Role for ${nameOf(b.userId)}`}
                    defaultValue={openRole ?? b.role}
                  >
                    {raid.slots.map((g) => (
                      <option key={g.name} value={g.name}>
                        {g.name}
                      </option>
                    ))}
                  </select>
                  <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
                    Give a spot
                  </button>
                </form>
              ))}
            </section>
          ) : null}
          {cant.length ? (
            <p className="raid__rest">
              <span className="field-label">Can't</span> {cant.map(who).join(", ")}
            </p>
          ) : null}
          {waiting.length ? (
            <p className="raid__rest">
              <span className="field-label">No reply yet</span> {waiting.map(nameOf).join(", ")}
            </p>
          ) : null}
        </RecordSheet>
      </div>
    </article>
  );
}
