import { capacity, type LfgMember, type LfgPost } from "@garrison/db";
import { untilText } from "@/components/DurationBar";
import { requestAction } from "../requests";
import { SeatLine } from "./Seats";

/** An open group: its seats filling up, and joining, leaving or closing it. */
export function GroupCard({
  guildId,
  post,
  members,
  channel,
  me,
  nameOf,
}: {
  guildId: string;
  post: LfgPost;
  members: LfgMember[];
  channel: string | null;
  me: string;
  nameOf: (id: string) => string;
}) {
  const total = capacity(post.slots);
  const left = Math.max(0, total - members.length);
  const mine = members.find((m) => m.userId === me);
  const roles = post.slots.length > 1 || Boolean(post.slots[0]?.name);
  const inRole = (name: string) => (roles ? members.filter((m) => m.slotName === name) : members);
  const openRole = post.slots.find((s) => inRole(s.name).length < s.count)?.name;
  const until = post.startsAt.getTime() - Date.now();
  const hidden = (kind: string) => (
    <>
      <input type="hidden" name="guildId" value={guildId} />
      <input type="hidden" name="page" value="rally" />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="id" value={post.id} />
    </>
  );
  return (
    <article className="g-card raid" aria-label={post.title}>
      <div className="raid__head">
        <div className="raid__what">
          <h3 className="raid__title">{post.title}</h3>
          <p className="raid__facts">
            {[
              until > 60_000 ? `Starts ${untilText(until)}` : "On now",
              channel ? `#${channel}` : "",
              `host ${post.hostId === me ? "you" : nameOf(post.hostId)}`,
            ]
              .filter(Boolean)
              .join(" · ")}
          </p>
          {post.note ? <p className="raid__note">{post.note}</p> : null}
        </div>
        <span className={`g-badge ${left ? "g-badge--accent" : "g-badge--go"}`}>
          {left === 0 ? "Full" : left === 1 ? "1 left" : `${left} open`}
        </span>
      </div>
      <ul className="seat-lines">
        {post.slots.map((s) => {
          const here = inRole(s.name);
          return (
            <SeatLine
              key={s.name || "seats"}
              name={s.name || "Players"}
              count={s.count}
              taken={here.length}
              people={here.map((m) => ({
                id: m.userId,
                name: nameOf(m.userId),
                you: m.userId === me,
              }))}
            />
          );
        })}
      </ul>
      <div className="raid__foot">
        {mine ? (
          <form action={requestAction} className="act-row">
            {hidden("lfg_leave")}
            <span className="you-line">
              You're in{roles && mine.slotName ? ` as ${mine.slotName}` : ""}
            </span>
            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
              Leave
            </button>
          </form>
        ) : post.status === "open" ? (
          <form action={requestAction} className="act-row">
            {hidden("lfg_join")}
            {roles ? (
              <select
                className="g-input g-input--sm"
                name="role"
                aria-label={`Role in ${post.title}`}
                defaultValue={openRole}
              >
                {post.slots.map((g) => (
                  <option key={g.name} value={g.name}>
                    {g.name}
                  </option>
                ))}
              </select>
            ) : (
              <input type="hidden" name="role" value="" />
            )}
            <button type="submit" className="g-btn g-btn--secondary g-btn--sm">
              Join
            </button>
          </form>
        ) : (
          <span className="raid__count">Every seat is taken.</span>
        )}
        <form action={requestAction}>
          {hidden("close_lfg")}
          <button type="submit" className="g-btn g-btn--ghost g-btn--sm">
            Close group
          </button>
        </form>
      </div>
    </article>
  );
}
