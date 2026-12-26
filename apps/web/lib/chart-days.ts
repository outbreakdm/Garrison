import type { ChartPoint } from "@/components/insights/Chart";

const day = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", timeZone: "UTC" });

/** One chart column for each of the last UTC days, the last value being today's. */
export function dayPoints<T>(
  values: T[],
  point: (v: T) => Omit<ChartPoint, "label">,
  now = Date.now(),
): ChartPoint[] {
  return values.map((v, i) => ({
    label: day.format(now - (values.length - 1 - i) * 86_400_000),
    ...point(v),
  }));
}
