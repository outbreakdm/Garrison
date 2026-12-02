import { type Db, listJobRuns, listWebhookHealth, requestQueue } from "@garrison/db";

/**
 * Alerts to Garrison staff (docs/ROADMAP.md S5): posted to a Discord webhook the owner makes
 * (`STAFF_ALERT_WEBHOOK_URL`, a secret), checked every minute. Each problem is said at most
 * once an hour, and once more when it clears. The bot not answering at all is the Cloudflare
 * Worker's alert (apps/bot-cloudflare), since a stopped bot can't say so itself.
 */

export interface AlertCheckInput {
  /** Errors the bot logged in the last 10 minutes, and per 10 minutes over the hour before. */
  errorsNow: number;
  errorsBefore: number;
  queue: { waiting: number; oldestAt: Date | null };
  jobs: { name: string; overdue: boolean; failing: boolean; lastError: string | null }[];
  webhooks: {
    source: string;
    failsInRow: number;
    lastFailAt: Date | null;
    lastFail: string | null;
  }[];
  /** Sweep steps paused on purpose (kill switches): not worth an alert. */
  pausedSteps: Set<string>;
  now: number;
}

export const ALERT_LIMITS = {
  /** An error spike: at least this many in 10 minutes, and three times the usual. */
  spikeMin: 25,
  spikeTimes: 3,
  queueWaiting: 25,
  queueOldestMs: 5 * 60_000,
  webhookFails: 5,
} as const;

/** The problems right now, by key, with what to say. Pure, for tests. */
export function currentProblems(i: AlertCheckInput): Map<string, string> {
  const out = new Map<string, string>();
  if (
    i.errorsNow >= ALERT_LIMITS.spikeMin &&
    i.errorsNow >= ALERT_LIMITS.spikeTimes * Math.max(1, i.errorsBefore)
  )
    out.set(
      "errors",
      `Error spike: ${i.errorsNow} errors in the last 10 minutes (usually about ${Math.round(i.errorsBefore)}).`,
    );
  const oldest = i.queue.oldestAt ? i.now - i.queue.oldestAt.getTime() : 0;
  if (i.queue.waiting >= ALERT_LIMITS.queueWaiting || oldest >= ALERT_LIMITS.queueOldestMs)
    out.set(
      "queue",
      `Dashboard requests are piling up: ${i.queue.waiting} waiting, the oldest for ${Math.round(oldest / 60_000)} min.`,
    );
  for (const j of i.jobs) {
    if (i.pausedSteps.has(j.name)) continue;
    if (j.overdue)
      out.set(`job:${j.name}`, `Job "${j.name}" is overdue: it hasn't worked in a while.`);
  }
  for (const w of i.webhooks) {
    if (w.failsInRow < ALERT_LIMITS.webhookFails) continue;
    if (!w.lastFailAt || i.now - w.lastFailAt.getTime() > 60 * 60_000) continue;
    out.set(
      `webhook:${w.source}`,
      `The ${w.source} webhook failed ${w.failsInRow} times in a row (last: ${w.lastFail ?? "unknown"}).`,
    );
  }
  return out;
}

const REPEAT_MS = 60 * 60_000;

export class StaffAlerts {
  /** Problem key → when it was last said. */
  private said = new Map<string, number>();
  /** Error times (ms) over the last 70 minutes, for the spike check. */
  private errors: number[] = [];

  constructor(
    private readonly url: string | null,
    private readonly post: (url: string, content: string) => Promise<void> = postToDiscord,
  ) {}

  get enabled() {
    return Boolean(this.url);
  }

  /** The error log calls this for every error (not warnings). */
  noteError(at = Date.now()) {
    this.errors.push(at);
    if (this.errors.length > 20_000) this.errors.splice(0, this.errors.length - 20_000);
  }

  private errorCounts(now: number) {
    const cutoff = now - 70 * 60_000;
    while (this.errors.length && (this.errors[0] ?? 0) < cutoff) this.errors.shift();
    const recent = this.errors.filter((t) => t >= now - 10 * 60_000).length;
    const before = this.errors.filter(
      (t) => t < now - 10 * 60_000 && t >= now - 70 * 60_000,
    ).length;
    return { now: recent, before: before / 6 };
  }

  /** Check everything and post what's new (or cleared). Never throws. */
  async check(db: Db, pausedSteps: Set<string>, now = Date.now()) {
    if (!this.url) return;
    try {
      const [queue, jobs, webhooks] = await Promise.all([
        requestQueue(db),
        listJobRuns(db, new Date(now)),
        listWebhookHealth(db),
      ]);
      const counts = this.errorCounts(now);
      const problems = currentProblems({
        errorsNow: counts.now,
        errorsBefore: counts.before,
        queue,
        jobs,
        webhooks,
        pausedSteps,
        now,
      });
      for (const [key, text] of problems) {
        const last = this.said.get(key);
        if (last && now - last < REPEAT_MS) continue;
        this.said.set(key, now);
        await this.post(this.url, `🔴 ${text}\n-# /staff/system has the details.`);
      }
      for (const key of [...this.said.keys()]) {
        if (problems.has(key)) continue;
        this.said.delete(key);
        await this.post(this.url, `🟢 Cleared: ${key.replace(":", " ")}.`);
      }
    } catch {
      // An alert that can't be checked or sent mustn't break anything else.
    }
  }
}

async function postToDiscord(url: string, content: string) {
  await fetch(url, {
    method: "POST",
    headers: { "content-type": "application/json" },
    // No pings, ever: alert text can include names and reasons.
    body: JSON.stringify({ content: content.slice(0, 1900), allowed_mentions: { parse: [] } }),
    signal: AbortSignal.timeout(10_000),
  });
}
