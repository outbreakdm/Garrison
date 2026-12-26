import type { MemberAttendance, OpsEvent, OpsSignup, raidFill } from "@garrison/db";
import { AutoSaveCard } from "@/components/AutoSave";
import { ProTag } from "@/components/cards/CardEditor";
import { formatTime } from "@/components/format";
import { HowItWorks } from "@/components/HowItWorks";
import { Chart } from "@/components/insights/Chart";
import { ListRow, ListRows, RowInside } from "@/components/ListRow";
import { RecordSheet } from "@/components/RecordSheet";
import { RowSwitch, SettingRow, SettingRows } from "@/components/SettingRow";
import { undoChange } from "../settings/actions";
import { markAttendance, saveAttendance } from "./actions";

type Fill = Awaited<ReturnType<typeof raidFill>>;
type Recent = { event: OpsEvent; signups: OpsSignup[] };

/** How full each raid was: a column of taken spots in a column of all of them. */
export function FillChart({ raids }: { raids: Fill }) {
  const seen = new Map<string, number>();
  return (
    <section className="g-card card-col" aria-labelledby="fill-title">
      <div className="card-head">
        <h2 className="card-title" id="fill-title">
          Signups against spots
        </h2>
        <span className="g-help">
          {raids.length === 1 ? "Your one raid so far." : `The last ${raids.length} raids.`}
        </span>
      </div>
      <Chart
        label="Signups against spots, raid by raid"
        points={raids.map((r) => {
          // Labels name the column, so two raids on one day still need their own.
          const day = new Intl.DateTimeFormat("en-US", {
            month: "short",
            day: "numeric",
            timeZone: r.timezone,
          }).format(r.startsAt);
          const n = (seen.get(day) ?? 0) + 1;
          seen.set(day, n);
          return {
            label: n > 1 ? `${day} (${n})` : day,
            value: r.signed,
            before: r.spots,
            note: r.title,
          };
        })}
        names={{ value: "signed up", before: "spots" }}
        empty="Fills in as members sign up."
      />
    </section>
  );
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Attendance: the switch, how reliable each member is, and the marks on recent raids. */
export function Attendance({
  guildId,
  pro,
  tracking,
  reliability,
  recent,
  nameOf,
}: {
  guildId: string;
  pro: boolean;
  tracking: boolean;
  reliability: MemberAttendance[];
  recent: Recent[];
  nameOf: (id: string) => string;
}) {
  // By name, so a row stays put when its mark changes.
  const raids = recent
    .filter((r) => r.signups.length)
    .map((r) => ({
      ...r,
      signups: r.signups.toSorted((a, b) => nameOf(a.userId).localeCompare(nameOf(b.userId))),
    }));
  // A server back on Free can still turn it off.
  const can = pro || tracking;
  return (
    <AutoSaveCard
      id="attendance"
      title="Attendance"
      action={saveAttendance}
      undo={undoChange}
      guildId={guildId}
      stamp={String(tracking)}
      saveLabel="Save attendance"
      footer={
        pro ? (
          <>
            <h3 className="field-label att__title">Showed up, last 90 days</h3>
            {reliability.length ? (
              <ListRows>
                {reliability.map((r) => {
                  const pct = r.reliability ?? 0;
                  const missed = r.raidsMissed + r.groupsMissed;
                  return (
                    <ListRow
                      key={r.userId}
                      name={nameOf(r.userId)}
                      detail={[
                        r.raidsShown + r.raidsMissed
                          ? `${r.raidsShown} of ${plural(r.raidsShown + r.raidsMissed, "raid")}`
                          : "",
                        r.groupsShown + r.groupsMissed
                          ? `${r.groupsShown} of ${plural(r.groupsShown + r.groupsMissed, "group")}`
                          : "",
                        missed ? plural(missed, "no-show") : "",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                      meta={
                        <span
                          className={`g-badge ${pct >= 80 ? "g-badge--go" : pct >= 50 ? "g-badge--caution" : "g-badge--alert"}`}
                        >
                          {pct}%
                        </span>
                      }
                    />
                  );
                })}
              </ListRows>
            ) : (
              <p className="queue__empty muted">
                {tracking
                  ? "Nothing yet. Marks appear once a tracked raid or group has started."
                  : "Turn tracking on to start counting."}
              </p>
            )}
            {raids.length ? (
              <>
                <h3 className="field-label att__title">Recent raids</h3>
                <ListRows>
                  {raids.map(({ event, signups }) => {
                    const there = signups.filter((s) => s.attended === true).length;
                    const missed = signups.filter((s) => s.attended === false).length;
                    const when = formatTime(event.startsAt, event.timezone);
                    return (
                      <li key={event.id} className="rec-row">
                        <RecordSheet
                          id={`att-${event.id}`}
                          openFor={`att-${event.id}`}
                          title={event.title}
                          about={when}
                          triggerLabel={`Open attendance for ${event.title}, ${when}`}
                          row={
                            <RowInside
                              name={event.title}
                              detail={when}
                              meta={
                                there + missed
                                  ? `${there} there${missed ? ` · ${plural(missed, "no-show")}` : ""}`
                                  : "Not marked"
                              }
                            />
                          }
                        >
                          <p className="g-help">
                            Correct a mark if someone was there but not in voice, or the other way
                            round.
                          </p>
                          <ul className="att-list">
                            {signups.map((s) => (
                              <li key={s.userId}>
                                <span className="att-list__who">{nameOf(s.userId)}</span>
                                <span
                                  className={`g-badge ${s.attended === true ? "g-badge--go" : s.attended === false ? "g-badge--alert" : ""}`}
                                >
                                  {s.attended === true
                                    ? "Showed up"
                                    : s.attended === false
                                      ? "No-show"
                                      : "Not marked"}
                                </span>
                                <form action={markAttendance}>
                                  <input type="hidden" name="guildId" value={guildId} />
                                  <input type="hidden" name="eventId" value={event.id} />
                                  <input type="hidden" name="userId" value={s.userId} />
                                  <input
                                    type="hidden"
                                    name="mark"
                                    value={s.attended === true ? "no" : "yes"}
                                  />
                                  <button
                                    type="submit"
                                    className="g-btn g-btn--ghost g-btn--sm"
                                    aria-label={`Mark ${nameOf(s.userId)} ${s.attended === true ? "a no-show" : "as there"}`}
                                  >
                                    {s.attended === true ? "Mark no-show" : "Mark there"}
                                  </button>
                                </form>
                              </li>
                            ))}
                          </ul>
                        </RecordSheet>
                      </li>
                    );
                  })}
                </ListRows>
              </>
            ) : null}
          </>
        ) : null
      }
    >
      <SettingRows>
        <SettingRow
          name={
            <>
              Track attendance from voice <ProTag on={pro} />
            </>
          }
          help={
            pro
              ? "Anyone in a voice channel here from 10 minutes before the start to 45 after counts as there."
              : "See who shows up to raids and groups, member by member, over 90 days."
          }
          warn={tracking && !pro ? "Paused while this server is on Free." : null}
          value={can ? undefined : "Off"}
          off
          htmlFor={can ? "track-attendance" : undefined}
          control={
            can ? (
              <RowSwitch id="track-attendance" name="trackAttendance" defaultChecked={tracking} />
            ) : null
          }
        />
      </SettingRows>
      <HowItWorks>
        Raids and groups both count. Anyone not seen by then is a no-show. Bench players and people
        who left before the start don't count.
      </HowItWorks>
    </AutoSaveCard>
  );
}
