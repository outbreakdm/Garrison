/** The top of a chart: a clean number at or above the tallest value whose half is clean too. */
export function niceMax(v: number): number {
  if (!(v > 4)) return 4;
  const step = 10 ** Math.floor(Math.log10(v));
  for (const m of [1, 2, 4, 6, 8, 10]) if (v <= m * step) return m * step;
  return 10 * step;
}

/** A tick: 800, 2,000, 40K, 1.5M. */
export function compact(v: number): string {
  if (v < 10_000) return v.toLocaleString("en-US");
  return v.toLocaleString("en-US", { notation: "compact", maximumFractionDigits: 1 });
}

/** The change from one period to the next as a whole percent; null when there's no "from". */
export function change(before: number, now: number): number | null {
  return before > 0 ? Math.round(((now - before) / before) * 100) : null;
}

/** The faint shape an empty chart shows: a gentle rise, the same every time. */
export function ghost(w: number, h: number): string {
  const ys = [0.72, 0.6, 0.66, 0.46, 0.54, 0.34, 0.4, 0.24];
  const step = w / (ys.length - 1);
  return ys
    .map((y, i) => {
      if (!i) return `M0,${(y * h).toFixed(1)}`;
      const mid = (i - 0.5) * step;
      const from = (ys[i - 1] ?? y) * h;
      return `C${mid.toFixed(1)},${from.toFixed(1)} ${mid.toFixed(1)},${(y * h).toFixed(1)} ${(i * step).toFixed(1)},${(y * h).toFixed(1)}`;
    })
    .join("");
}
