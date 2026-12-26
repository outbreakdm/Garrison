/** "4 min ago", "3 h ago", "2 d ago": short, for queue rows. Server-rendered. */
export function ago(date: Date, now = Date.now()) {
  const s = Math.max(0, Math.round((now - date.getTime()) / 1000));
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.round(s / 60)} min ago`;
  if (s < 172_800) return `${Math.round(s / 3600)} h ago`;
  return `${Math.round(s / 86_400)} d ago`;
}

/** "1 h", "30 min": how a first-reply goal reads. */
export function goalLabel(minutes: number) {
  if (minutes < 60) return `${minutes} min`;
  if (minutes < 1440) return `${minutes / 60} h`;
  return `${minutes / 1440} day${minutes === 1440 ? "" : "s"}`;
}

/** "4m", "1h 37m", "2d 3h": a duration for analytics tiles. */
export function span(minutes: number | null) {
  if (minutes === null || !Number.isFinite(minutes)) return "—";
  const m = Math.max(0, Math.round(minutes));
  if (m < 1) return "<1m";
  if (m < 60) return `${m}m`;
  if (m < 1440) {
    const h = Math.floor(m / 60);
    const rest = m % 60;
    return rest ? `${h}h ${rest}m` : `${h}h`;
  }
  const d = Math.floor(m / 1440);
  const h = Math.round((m % 1440) / 60);
  return h ? `${d}d ${h}h` : `${d}d`;
}

/** The days (or weeks) of a range, as the YYYY-MM-DD keys the database groups by. */
export function bucketKeys(since: Date, until: Date, tz: string, week: boolean) {
  const fmt = new Intl.DateTimeFormat("en-CA", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });
  const keys: string[] = [];
  for (let t = since.getTime(); t <= until.getTime(); t += 43_200_000) {
    let key = fmt.format(new Date(t));
    if (week) {
      const d = new Date(`${key}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
      key = d.toISOString().slice(0, 10);
    }
    if (keys[keys.length - 1] !== key && !keys.includes(key)) keys.push(key);
  }
  return keys;
}
/** "Nov 14" for one of those keys. */
export const dayLabel = (key: string) =>
  new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" }).format(
    new Date(`${key}T00:00:00Z`),
  );
