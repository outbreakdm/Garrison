import type { ReactNode } from "react";

export interface BarItem {
  key: string;
  name: ReactNode;
  /** A quieter word after the name: a role, a category. */
  note?: ReactNode;
  value: number;
  /** What the number says, when it isn't just the number: "12 for, 3 against". */
  text?: ReactNode;
}

/**
 * Things against each other, a bar each: joins by invite, members by level, votes by idea.
 * Counts over time are a Chart. Bars are SVG: the CSP forbids inline styles.
 */
export function BarList({ items, unit }: { items: BarItem[]; unit: string }) {
  const most = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="bands">
      {items.map((i) => (
        <li key={i.key}>
          <span className="bands__level">{i.name}</span>
          <span className="bands__role">{i.note}</span>
          <svg className="bands__bar" aria-hidden="true">
            <rect className="bands__track" width="100%" height="12" rx="4" />
            <rect className="bands__fill" width={`${(i.value / most) * 100}%`} height="12" rx="4" />
          </svg>
          <span className="bands__n">
            {i.text ?? i.value.toLocaleString("en-US")}
            {i.text ? null : <span className="sr-only"> {unit}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}
