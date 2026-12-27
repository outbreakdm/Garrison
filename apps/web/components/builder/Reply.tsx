import {
  type Block,
  type Inline,
  type NamedItem,
  type PlanGroup,
  replyBlocks,
} from "@/lib/qm-builder";

/** Words for a mark that color alone would carry. */
const STATE = { new: "new", changed: "changed", gone: "deleted" } as const;

function Line({ parts }: { parts: Inline[] }) {
  return parts.map((p, i) => {
    const key = `${i}${p.t}`;
    if (p.t === "bold") return <strong key={key}>{p.text}</strong>;
    if (p.t === "code") return <code key={key}>{p.text}</code>;
    if (p.t === "item")
      return (
        <span
          key={key}
          className="aib-chip"
          data-state={p.item.state}
          title={p.item.state ? `${STATE[p.item.state]} in this draft` : undefined}
        >
          {p.item.kind === "role" ? "@" : "#"}
          {p.item.name}
        </span>
      );
    return <span key={key}>{p.text}</span>;
  });
}

const keyOf = (b: Block, i: number) => `${i}${b.t}`;

/** One of Garrison's replies: paragraphs and lists, with the server's own channels and roles marked. */
export function ReplyText({ text, items }: { text: string; items: NamedItem[] }) {
  return (
    <div className="aib-reply">
      {replyBlocks(text, items).map((b, i) => {
        if (b.t === "p")
          return (
            <p key={keyOf(b, i)}>
              {b.lines.map((l, j) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a reply never changes
                <span className="aib-reply__line" key={j}>
                  <Line parts={l} />
                </span>
              ))}
            </p>
          );
        const rows = b.items.map((l, j) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a reply never changes
          <li key={j}>
            <Line parts={l} />
          </li>
        ));
        return b.ordered ? <ol key={keyOf(b, i)}>{rows}</ol> : <ul key={keyOf(b, i)}>{rows}</ul>;
      })}
    </div>
  );
}

export function Delta({
  added,
  changed,
  deleted,
}: Pick<PlanGroup, "added" | "changed" | "deleted">) {
  return (
    <span className="aib-delta">
      {added ? <span className="aib-delta__new">{added} new</span> : null}
      {changed ? <span className="aib-delta__changed">{changed} changed</span> : null}
      {deleted ? <span className="aib-delta__gone">{deleted} deleted</span> : null}
    </span>
  );
}

/** How many names a row of the card shows before "+4". */
const SHOWN = 4;

/**
 * The draft a reply made, under it: what it does in each part of the server. While it waits,
 * each row opens that tab of the panel. One that's settled says what became of it.
 */
export function PlanCard({
  title,
  groups,
  live,
  status,
  href,
}: {
  title: string;
  groups: PlanGroup[];
  /** The waiting draft: its rows open the panel. */
  live: boolean;
  /** "14 changes, not applied yet" */
  status: string;
  /** Where a settled one's undo is. */
  href?: string;
}) {
  if (!live)
    return (
      <p className="aib-past">
        <span className="aib-past__title">{title}</span>
        <span className="aib-past__status">{status}</span>
        {href ? <a href={href}>Undo or details</a> : null}
      </p>
    );
  return (
    <section className="aib-card" aria-label={`Draft: ${title}`}>
      <header className="aib-card__head">
        <span className="aib-card__heading">
          <strong>{title}</strong>
          <span>{status}</span>
        </span>
        <a className="g-btn g-btn--primary g-btn--sm" href="#qm-plan" data-panel-tab="channels">
          Review draft
        </a>
      </header>
      <ul className="aib-card__rows">
        {groups.map((g) => (
          <li key={g.tab}>
            <a className="aib-card__row" href="#qm-plan" data-panel-tab={g.tab}>
              <span className="aib-card__label">{g.label}</span>
              <span className="aib-card__names">
                {g.names.slice(0, SHOWN).join(", ")}
                {g.names.length > SHOWN ? ` +${g.names.length - SHOWN}` : ""}
              </span>
              <Delta added={g.added} changed={g.changed} deleted={g.deleted} />
            </a>
          </li>
        ))}
      </ul>
    </section>
  );
}
