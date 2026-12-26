/** Someone in a seat. `soft` is a maybe (late, tentative): there, but drawn lighter. */
export interface Seated {
  id: string;
  name: string;
  you?: boolean;
  soft?: boolean;
}

const initial = (name: string) => (name.match(/[\p{L}\p{N}]/u)?.[0] ?? "?").toUpperCase();

/**
 * A role's seats, one square each: taken ones carry the member's initial, open ones are
 * outlines, so a roster is seen filling up. The words beside it carry the count.
 */
export function SeatLine({
  name,
  count,
  taken,
  people,
}: {
  name: string;
  count: number;
  /** How many count toward the role, when that isn't everyone shown (tentative isn't). */
  taken: number;
  people: Seated[];
}) {
  const open = Math.max(0, count - people.length);
  const names = people.map((p) => (p.you ? "You" : p.name));
  return (
    <li className="seat-line" data-full={taken >= count ? "" : undefined}>
      <span className="seat-line__name">{name}</span>
      <span
        className="seat-line__seats"
        role="img"
        aria-label={`${name}: ${taken} of ${count}${names.length ? `. ${names.join(", ")}` : ""}`}
      >
        {people.map((p) => (
          <span
            key={p.id}
            className={`pip${p.you ? " pip--you" : ""}${p.soft ? " pip--soft" : ""}`}
            title={p.you ? "You" : p.name}
          >
            {initial(p.name)}
          </span>
        ))}
        {Array.from({ length: open }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: open seats are all alike
          <span key={i} className="pip pip--open" />
        ))}
      </span>
      <span className="seat-line__n" aria-hidden="true">
        {taken}/{count}
      </span>
    </li>
  );
}
