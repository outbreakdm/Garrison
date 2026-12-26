import Link from "next/link";
import type { ReactNode } from "react";

interface RowParts {
  /** A badge or an avatar before the name. */
  lead?: ReactNode;
  name: ReactNode;
  detail?: ReactNode;
  meta?: ReactNode;
}

/**
 * One record in a list: what it is, a quieter line about it, and when or how many on the right.
 * With `href` the whole row is a link. For a record that opens in place, put a RecordSheet in a
 * `<li className="rec-row">` with RowInside as its row. Settings use SettingRow instead.
 */
export function ListRows({
  tags,
  children,
}: {
  /** Every row leads with a tag: draw them one width ("wide" for longer words). */
  tags?: "short" | "wide";
  children: ReactNode;
}) {
  return (
    <ul
      className={`rec-rows${tags ? " rec-rows--tags" : ""}${tags === "wide" ? " rec-rows--wide" : ""}`}
    >
      {children}
    </ul>
  );
}

export function ListRow({ href, ...parts }: RowParts & { href?: string }) {
  return (
    <li className="rec-row">
      {href ? (
        <Link className="rec-row__in" href={href} prefetch={false} transitionTypes={["nav"]}>
          <RowInside {...parts} />
        </Link>
      ) : (
        <div className="rec-row__in">
          <RowInside {...parts} />
        </div>
      )}
    </li>
  );
}

export function RowInside({ lead, name, detail, meta }: RowParts) {
  return (
    <>
      {lead}
      <span className="rec-row__text">
        <span className="rec-row__name">{name}</span>
        {detail ? <span className="rec-row__detail">{detail}</span> : null}
      </span>
      {meta ? <span className="rec-row__meta">{meta}</span> : null}
    </>
  );
}
