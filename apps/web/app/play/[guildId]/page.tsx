import {
  AVAILABILITY_LABELS,
  getCalendarToken,
  getOpsTimezone,
  listActiveMembers,
  listOpenLfg,
  listOpsForCalendar,
  listRosterCharacters,
  listSignups,
  listUpcomingOps,
} from "@garrison/db";
import type { Metadata } from "next";
import { EmptyState } from "@/components/EmptyState";
import { formatTime } from "@/components/format";
import { OpsCalendar } from "@/components/OpsCalendar";
import { RecordSheet } from "@/components/RecordSheet";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { readFlash } from "@/lib/flash";
import { memberSpace } from "@/lib/member";
import { AnswerForm } from "../../servers/[guildId]/rally/AnswerForm";
import { playRequest } from "./actions";
import { MyCharacters } from "./MyCharacters";

export const metadata: Metadata = { title: "Groups and raids" };

/**
 * For players: a server's open groups (Rally) and upcoming raids (Ops), joined or
 * signed up for from the web. Any member of the server; everyone else gets a 404.
 */
export default async function PlayPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  // Members only, checked live (shared with the layout, one check per request).
  const { session, guild } = await memberSpace(guildId);
  const db = await getDb();
  const [groups, raids, tz, flash, calendarRaids, feed] = await Promise.all([
    listOpenLfg(db, guild.id),
    listUpcomingOps(db, guild.id),
    getOpsTimezone(db, guild.id),
    readFlash(),
    listOpsForCalendar(db, guild.id, new Date(Date.now() - 14 * 86_400_000)),
    getCalendarToken(db, guild.id),
  ]);
  const feedUrl = feed ? `${env().APP_URL}/calendar/${guild.id}/${feed}.ics` : null;
  const [members, signups, myCharacters] = await Promise.all([
    Promise.all(groups.map((g) => listActiveMembers(db, g.id))),
    Promise.all(raids.slice(0, 20).map((r) => listSignups(db, r.id))),
    listRosterCharacters(db, guild.id, [session.userId]),
  ]);
  const me = session.userId;
  const hidden = (kind: string, id: string) => (
    <>
      <input type="hidden" name="guildId" value={guild.id} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={id} />
    </>
  );

  return (
    <div className="member__page">
      <div className="page-head">
        <div>
          <h1>Groups and raids</h1>
          <p>Join a group or sign up for a raid here; Garrison updates the cards in Discord.</p>
        </div>
      </div>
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

      {groups.length ? (
        <section className="g-card" aria-labelledby="groups-title">
          <div className="card-head">
            <h2 className="card-title" id="groups-title">
              Open groups <span className="count">{groups.length}</span>
            </h2>
          </div>
          <ul className="play-rows">
            {groups.map((g, i) => {
              const here = members[i] ?? [];
              const mine = here.some((m) => m.userId === me);
              const seats = g.slots.map((s) => ({
                name: s.name,
                label: s.name || "Players",
                taken: here.filter((m) => m.slotName === s.name).length,
                of: s.count,
              }));
              return (
                <li key={g.id} className="play-row">
                  <span className="rec-row__text">
                    <span className="rec-row__name">{g.title}</span>
                    <span className="rec-row__detail">{formatTime(g.startsAt, tz)}</span>
                  </span>
                  <Seats seats={seats} />
                  {mine ? (
                    <>
                      <span className="g-badge g-badge--go">You're in</span>
                      <form action={playRequest}>
                        {hidden("lfg_leave", g.id)}
                        <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
                          Leave
                        </button>
                      </form>
                    </>
                  ) : g.status === "open" ? (
                    <RecordSheet
                      id={`join-${g.id}`}
                      title={g.title}
                      about={formatTime(g.startsAt, tz)}
                      button={{ label: "Join", small: true }}
                      triggerLabel={`Join ${g.title}`}
                      foot={
                        <button
                          type="submit"
                          form={`join-${g.id}-form`}
                          className="g-btn g-btn--primary"
                        >
                          Join
                        </button>
                      }
                    >
                      <form action={playRequest} id={`join-${g.id}-form`} className="sheet-form">
                        {hidden("lfg_join", g.id)}
                        <RolePick
                          seats={seats}
                          picked={seats.find((s) => s.taken < s.of)?.name}
                          full="Full"
                        />
                      </form>
                    </RecordSheet>
                  ) : (
                    <span className="g-badge g-badge--off">Full</span>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <EmptyState mark="groups" title="No open groups">
          Post one with /lfg in Discord, and it shows here for everyone to join.
        </EmptyState>
      )}

      {raids.length ? (
        <section className="g-card" aria-labelledby="raids-title">
          <div className="card-head">
            <h2 className="card-title" id="raids-title">
              Upcoming raids <span className="count">{raids.length}</span>
            </h2>
          </div>
          <ul className="play-rows">
            {raids.slice(0, 20).map((r, i) => {
              const list = signups[i] ?? [];
              const mine = list.find((s) => s.userId === me);
              const organized = r.style === "organized";
              const when = formatTime(r.startsAt, r.timezone);
              const coming = list.filter(
                (x) => x.availability === "coming" || x.availability === "late",
              ).length;
              const seats = r.slots.map((s) => ({
                name: s.name,
                label: s.name,
                taken: list.filter((x) => x.role === s.name && !x.bench).length,
                of: s.count,
              }));
              const answer = !mine
                ? null
                : organized
                  ? mine.availability
                    ? `${AVAILABILITY_LABELS[mine.availability as "coming"]}${mine.role ? ` · ${mine.role}` : ""}`
                    : null
                  : mine.bench
                    ? `Bench · ${mine.role}`
                    : mine.role;
              return (
                <li key={r.id} className="play-row">
                  <span className="rec-row__text">
                    <span className="rec-row__name">{r.title}</span>
                    <span className="rec-row__detail">
                      {when}
                      {organized ? ` · officers pick the lineup · ${coming} coming` : ""}
                    </span>
                  </span>
                  {organized ? null : <Seats seats={seats} />}
                  {answer ? <span className="g-badge g-badge--go">{answer}</span> : null}
                  <RecordSheet
                    id={`raid-${r.id}`}
                    title={r.title}
                    about={organized ? `${when}. Officers pick the lineup from the answers.` : when}
                    button={{
                      label: answer ? "Change" : organized ? "Answer" : "Sign up",
                      small: true,
                    }}
                    triggerLabel={`${answer ? "Change your answer for" : "Sign up for"} ${r.title}`}
                    foot={
                      <>
                        {mine && !organized ? (
                          <button
                            type="submit"
                            form={`leave-${r.id}`}
                            className="g-btn g-btn--ghost"
                          >
                            Leave this raid
                          </button>
                        ) : null}
                        <button
                          type="submit"
                          form={`raid-${r.id}-form`}
                          className="g-btn g-btn--primary"
                        >
                          {answer ? "Save" : organized ? "Send answer" : "Sign up"}
                        </button>
                      </>
                    }
                  >
                    {organized ? (
                      <AnswerForm
                        id={`raid-${r.id}-form`}
                        action={playRequest}
                        hidden={
                          <>
                            <input type="hidden" name="guildId" value={guild.id} />
                            <input type="hidden" name="kind" value="raid_answer" />
                            <input type="hidden" name="eventId" value={r.id} />
                          </>
                        }
                        raid={r}
                        mine={mine}
                        characters={myCharacters}
                      />
                    ) : (
                      <>
                        <form action={playRequest} id={`raid-${r.id}-form`} className="sheet-form">
                          {hidden("raid_signup", r.id)}
                          <RolePick
                            seats={seats}
                            picked={mine?.role ?? seats.find((s) => s.taken < s.of)?.name}
                            full="Bench"
                          />
                        </form>
                        {mine ? (
                          <form action={playRequest} id={`leave-${r.id}`}>
                            {hidden("raid_withdraw", r.id)}
                          </form>
                        ) : null}
                      </>
                    )}
                  </RecordSheet>
                </li>
              );
            })}
          </ul>
        </section>
      ) : (
        <EmptyState mark="raids" title="No raids scheduled">
          When the officers schedule one, you sign up for it here or in Discord.
        </EmptyState>
      )}

      <MyCharacters guildId={guild.id} userId={me} />

      <section className="g-card card-col" aria-labelledby="calendar-title">
        <div className="queue__head">
          <h2 className="card-title" id="calendar-title">
            Calendar
          </h2>
          {feedUrl ? (
            <a
              className="g-btn g-btn--secondary g-btn--sm"
              href={feedUrl.replace(/^https?:/, "webcal:")}
            >
              Add to your calendar
            </a>
          ) : null}
        </div>
        <OpsCalendar raids={calendarRaids} timeZone={tz} />
        {feedUrl ? (
          <p className="g-help">
            Or paste this link into Google Calendar (Other calendars → From URL):{" "}
            <span className="mono">{feedUrl}</span>
          </p>
        ) : null}
      </section>
    </div>
  );
}

interface Seat {
  name: string;
  label: string;
  taken: number;
  of: number;
}

/** Each role and how full it is: "Tank 1/2". */
function Seats({ seats }: { seats: Seat[] }) {
  return (
    <span className="play-seats">
      {seats.map((s) => (
        <span className={s.taken >= s.of ? "play-seat is-full" : "play-seat"} key={s.name}>
          {s.label}{" "}
          <span className="play-seat__n">
            {s.taken}/{s.of}
          </span>
        </span>
      ))}
    </span>
  );
}

/** The role to play, a row each with the room left. `full` says what a full role means. */
function RolePick({
  seats,
  picked,
  full,
}: {
  seats: Seat[];
  picked: string | undefined;
  full: string;
}) {
  return (
    <fieldset className="role-pick">
      <legend className="field-label">Your role</legend>
      {seats.map((s, i) => (
        <label className="role-pick__item" key={s.name}>
          <input
            type="radio"
            name="role"
            value={s.name}
            defaultChecked={picked === undefined ? i === 0 : s.name === picked}
            disabled={full === "Full" && s.taken >= s.of}
          />
          <span>{s.name || "Player"}</span>
          <span className="role-pick__n">
            {s.taken >= s.of ? `${full} · ` : ""}
            {s.taken}/{s.of}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
