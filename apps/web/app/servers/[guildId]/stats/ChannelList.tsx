/** One counter as Discord's channel list shows it. */
export interface CounterLook {
  key: string;
  name: string;
  /** In a channel the server picked, instead of one Garrison makes. */
  own: boolean;
  paused?: boolean;
}

/** The counters in Discord's channel list: Garrison's in their category, then the server's own. */
export function ChannelList({ category, counters }: { category: string; counters: CounterLook[] }) {
  const groups = [
    { name: category, rows: counters.filter((c) => !c.own) },
    { name: "Your channels", rows: counters.filter((c) => c.own) },
  ].filter((g) => g.rows.length);
  return (
    <figure className="dc dc-side">
      <figcaption className="sr-only">How the channels look in Discord's channel list</figcaption>
      {groups.map((g) => (
        <div className="dc-side__cat" key={g.name}>
          <span className="dc-side__cat-name">{g.name}</span>
          <ul className="dc-side__list">
            {g.rows.map((c) => (
              <li className="dc-side__row" key={c.key} data-paused={c.paused ? "" : undefined}>
                <span className="dc-side__glyph">
                  <svg viewBox="0 0 16 16" width="16" height="16" fill="none" aria-hidden="true">
                    <path
                      d="M2.5 6v4h2.6L8.5 13V3L5.1 6H2.5Z"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinejoin="round"
                    />
                    <path
                      d="M11 5.5a3.5 3.5 0 0 1 0 5"
                      stroke="currentColor"
                      strokeWidth="1.4"
                      strokeLinecap="round"
                    />
                  </svg>
                  {c.own ? null : (
                    <svg
                      className="dc-side__lock"
                      viewBox="0 0 16 16"
                      width="10"
                      height="10"
                      fill="currentColor"
                      aria-hidden="true"
                    >
                      <path d="M5 7V5a3 3 0 0 1 6 0v2h1v7H4V7h1Zm1.5 0h3V5a1.5 1.5 0 0 0-3 0v2Z" />
                    </svg>
                  )}
                </span>
                <span className="dc-side__name">{c.name}</span>
              </li>
            ))}
          </ul>
        </div>
      ))}
      {groups.length ? null : <p className="dc-side__empty">Your counters show here.</p>}
    </figure>
  );
}
