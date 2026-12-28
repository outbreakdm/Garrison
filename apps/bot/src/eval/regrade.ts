import { readFileSync } from "node:fs";
import { CASES } from "./cases.js";
import { grade } from "./grade.js";
import type { Row } from "./harness.js";

/**
 * Grades a saved run's answers again with the current cases and checks, without calling the
 * API: for when a check or Garrison's own validation changes.
 *
 *   pnpm --filter @garrison/bot exec tsx src/eval/regrade.ts <results.jsonl>
 */
const file = process.argv[2];
if (!file) throw new Error("Give the results.jsonl to grade again.");
const rows = readFileSync(file, "utf8")
  .trim()
  .split("\n")
  .map((l) => JSON.parse(l) as Row);
const byId = new Map(CASES.map((c) => [c.id, c]));
const tally: Record<string, { was: number; now: number; n: number }> = {};
for (const r of rows) {
  const c = byId.get(r.case);
  if (!c) continue;
  const now = grade(c, { reply: r.reply, plan: r.plan });
  let t = tally[r.model];
  if (!t) {
    t = { was: 0, now: 0, n: 0 };
    tally[r.model] = t;
  }
  t.n++;
  if (r.grade.pass) t.was++;
  if (now.pass) t.now++;
  if (r.grade.pass !== now.pass)
    console.log(
      `${r.case} (${r.model} #${r.rep}): ${r.grade.pass ? "pass" : "fail"} → ${now.pass ? "pass" : `fail: ${now.reasons.join("; ")}`}`,
    );
}
for (const [m, t] of Object.entries(tally))
  console.log(`${m}: ${t.was}/${t.n} → ${t.now}/${t.n} (${Math.round((100 * t.now) / t.n)}%)`);
