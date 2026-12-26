import Link from "next/link";
import type { ReactNode } from "react";

/**
 * One record in a list: what it is, a quieter line about it, and when or how many on the right.
 * With `href` the whole row is the link; with `action` (a RecordSheet) the row keeps its own
 * button. Settings use SettingRow instead.
 */
export function ListRows({ children }: { children: ReactNode }) {
  return <ul className="rec-rows">{children}</ul>;
}

export function ListRow({
  lead,
  name,
  detail,
  meta,
  href,
  action,
}: {
  /** A badge or an avatar before the name. */
  lead?: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  meta?: ReactNode;
  href?: string;
  action?: ReactNode;
}) {
  const inside = (
    <>
      {lead}
      <span className="rec-row__text">
        <span className="rec-row__name">{name}</span>
        {detail ? <span className="rec-row__detail">{detail}</span> : null}
      </span>
      {meta ? <span className="rec-row__meta">{meta}</span> : null}
    </>
  );
  return (
    <li className="rec-row">
      {href ? (
        <Link className="rec-row__in" href={href} prefetch={false} transitionTypes={["nav"]}>
          {inside}
        </Link>
      ) : (
        <div className="rec-row__in">
          {inside}
          {action}
        </div>
      )}
    </li>
  );
}
