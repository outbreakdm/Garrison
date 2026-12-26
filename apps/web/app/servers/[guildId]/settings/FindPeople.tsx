import type { ReactNode } from "react";
import { MemberAvatar } from "@/components/MemberAvatar";
import type { MemberCard } from "@/lib/discord";

/**
 * Find a member by name or ID, inside a popup on Settings → Access. The search is a plain GET:
 * the page comes back with who matched and the same popup open (`edit`).
 */
export function FindPeople({
  id,
  label,
  edit,
  query,
  found,
  skip,
  children,
}: {
  id: string;
  label: string;
  /** The popup's openFor. */
  edit: string;
  query: string;
  found: MemberCard[] | null;
  /** Already on the list. */
  skip: (m: MemberCard) => boolean;
  /** What can be done with someone found. */
  children: (m: MemberCard) => ReactNode;
}) {
  return (
    <div className="card-col">
      <search>
        <form method="get" className="find-row">
          <input type="hidden" name="tab" value="access" />
          <input type="hidden" name="edit" value={edit} />
          <label className="g-field" htmlFor={id}>
            <span className="field-label">{label}</span>
            <input
              className="g-input"
              id={id}
              name="access_q"
              type="search"
              maxLength={32}
              defaultValue={query}
              placeholder="Name or user ID"
            />
          </label>
          <button type="submit" className="g-btn g-btn--secondary">
            Find
          </button>
        </form>
      </search>
      {!query ? null : found === null ? (
        <p className="notice" role="alert">
          Discord didn't answer. Try again in a moment.
        </p>
      ) : found.length ? (
        <ul className="people">
          {found.slice(0, 8).map((m) => (
            <li className="people__row" key={m.id}>
              <span className="who">
                <MemberAvatar name={m.name} src={m.avatar} />
                <span>
                  {m.name} <span className="muted">{m.username}</span>
                </span>
              </span>
              {skip(m) ? (
                <span className="g-badge">Already here</span>
              ) : m.bot || !m.joinedAt ? (
                <span className="muted">{m.bot ? "A bot" : "Not in the server"}</span>
              ) : (
                children(m)
              )}
            </li>
          ))}
        </ul>
      ) : (
        <p className="g-help">Nobody here matches “{query}”. Try their user ID.</p>
      )}
    </div>
  );
}
