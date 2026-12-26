import { expect, it } from "vitest";
import { dayPoints } from "./chart-days";

it("labels each day, ending with today in UTC", () => {
  const now = Date.parse("2026-03-01T00:30:00Z");
  expect(dayPoints([1, 2, 3], (value) => ({ value }), now)).toEqual([
    { label: "Feb 27", value: 1 },
    { label: "Feb 28", value: 2 },
    { label: "Mar 1", value: 3 },
  ]);
});
