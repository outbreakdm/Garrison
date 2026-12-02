import { type Db, type JobRunUpdate, saveJobRuns } from "@garrison/db";

/**
 * What each background job did since the last write, for /staff/system (`job_runs`,
 * docs/ROADMAP.md S4). Kept in memory and written every half minute, so a job that runs every
 * few seconds costs nothing per run.
 */
export class JobTracker {
  private pending = new Map<string, JobRunUpdate>();

  private row(name: string, everyMs: number): JobRunUpdate {
    let r = this.pending.get(name);
    if (!r) {
      r = {
        name,
        everyMs,
        lastStartedAt: null,
        lastOkAt: null,
        lastErrorAt: null,
        lastError: null,
        lastMs: null,
        runs: 0,
        errors: 0,
      };
      this.pending.set(name, r);
    }
    r.everyMs = everyMs;
    return r;
  }

  started(name: string, everyMs: number, at = new Date()) {
    this.row(name, everyMs).lastStartedAt = at;
  }

  ok(name: string, everyMs: number, ms: number, at = new Date()) {
    const r = this.row(name, everyMs);
    r.lastOkAt = at;
    r.lastMs = Math.round(ms);
    r.runs++;
  }

  failed(name: string, everyMs: number, ms: number, error: unknown, at = new Date()) {
    const r = this.row(name, everyMs);
    r.lastErrorAt = at;
    r.lastError = error instanceof Error ? error.message : String(error);
    r.lastMs = Math.round(ms);
    r.runs++;
    r.errors++;
  }

  /** Write and forget what's waiting. A failed write drops it: the next runs say the same. */
  async flush(db: Db) {
    if (!this.pending.size) return;
    const rows = [...this.pending.values()];
    this.pending.clear();
    await saveJobRuns(db, rows).catch(() => {});
  }
}
