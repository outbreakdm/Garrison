import {
  clipText,
  type Db,
  errorFingerprint,
  type NewErrorEvent,
  newRefCode,
  readRefCode,
  recordErrors,
} from "@garrison/db";
import { serialize } from "./logger.js";

/**
 * The bot's side of the staff error log (docs/ROADMAP.md S1): every warning and error the
 * logger sees, kept in memory and written to `error_events` in batches. Bounded on purpose: a
 * storm of the same error keeps at most PER_FINGERPRINT a minute, and the buffer never holds
 * more than MAX_BUFFER (the oldest go first), so logging can't take the bot down.
 */
const MAX_BUFFER = 500;
const PER_FINGERPRINT = 10;
const WINDOW_MS = 60_000;

const SNOWFLAKE = /^\d{17,20}$/;
const id = (v: unknown) => (typeof v === "string" && SNOWFLAKE.test(v) ? v : null);

function errorText(error: unknown): string | null {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  if (error && typeof error === "object" && "message" in error)
    return String((error as { message: unknown }).message);
  return null;
}

export class ErrorLog {
  private buffer: NewErrorEvent[] = [];
  private seen = new Map<string, { at: number; n: number }>();
  /** Dropped by the per-fingerprint limit or a full buffer since the last flush. */
  dropped = 0;

  constructor(private readonly release: string | null = null) {}

  /** Keep one warning or error. Returns its reference code (the one in `data.ref`, if valid). */
  capture(
    level: "warn" | "error",
    msg: string,
    data: Record<string, unknown> | undefined,
    now = Date.now(),
  ): string {
    const ref = typeof data?.ref === "string" ? readRefCode(data.ref) : null;
    const code = ref ?? newRefCode();
    const context =
      [data?.kind, data?.command, data?.step, data?.module].find(
        (v): v is string => typeof v === "string" && v.length > 0,
      ) ?? null;
    const reason = errorText(data?.error);
    const message = clipText(reason ? `${msg}: ${reason}` : msg, 500);
    const fingerprint = errorFingerprint("bot", context, message);

    const window = this.seen.get(fingerprint);
    if (window && now - window.at < WINDOW_MS) {
      if (window.n >= PER_FINGERPRINT && !ref) {
        this.dropped++;
        return code;
      }
      window.n++;
    } else {
      this.seen.set(fingerprint, { at: now, n: 1 });
    }

    if (this.buffer.length >= MAX_BUFFER) {
      this.buffer.shift();
      this.dropped++;
    }
    this.buffer.push({
      code,
      source: "bot",
      level,
      message,
      fingerprint,
      context: context ? clipText(context, 120) : null,
      guildId: id(data?.guildId),
      userId: id(data?.userId),
      detail: data ? clipText(serialize(data), 4000) : null,
      release: this.release ? clipText(this.release, 64) : null,
      createdAt: new Date(now),
    });
    return code;
  }

  get pending() {
    return this.buffer.length;
  }

  /** Write what's waiting. A failed write keeps nothing: the console has the lines anyway. */
  async flush(db: Db, now = Date.now()): Promise<number> {
    for (const [key, w] of this.seen) if (now - w.at >= WINDOW_MS) this.seen.delete(key);
    if (!this.buffer.length) return 0;
    const rows = this.buffer;
    this.buffer = [];
    let written = 0;
    for (let i = 0; i < rows.length; i += 100) {
      const batch = rows.slice(i, i + 100);
      if (await recordErrors(db, batch)) written += batch.length;
    }
    return written;
  }
}
