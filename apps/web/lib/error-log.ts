import "server-only";
import {
  clipText,
  describeError,
  errorFingerprint,
  getWebSession,
  recordErrors,
} from "@garrison/db";
import { getDb } from "./db";
import { hashToken, isSnowflake } from "./security";
import { SESSION_COOKIE } from "./session";

const SECRET = /[\w-]{24,}\.[\w-]{6,}\.[\w-]{27,}|postgres(?:ql)?:\/\/[^\s"']+|sk_(live|test)_\w+/g;
const redact = (s: string) => s.replace(SECRET, "[redacted]");

function cookieValue(header: string | string[] | undefined, name: string): string | null {
  const raw = Array.isArray(header) ? header.join("; ") : (header ?? "");
  for (const part of raw.split(/;\s*/)) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq) === name) return decodeURIComponent(part.slice(eq + 1));
  }
  return null;
}

/** One dashboard server error, for the staff error log. Called from instrumentation.ts. */
export async function recordWebError(
  err: unknown,
  digest: string,
  request: { path: string; method: string; headers: Record<string, string | string[] | undefined> },
  context: { routePath: string; routeType: string },
) {
  const db = await getDb();
  const path = request.path.split("?")[0] ?? "";
  const guildId = path.match(/^\/(?:servers|play|verify|appeal)\/(\d{17,20})(?:\/|$)/)?.[1] ?? null;
  let userId: string | null = null;
  const token = cookieValue(request.headers.cookie, SESSION_COOKIE);
  if (token && token.length <= 100) {
    const session = await getWebSession(db, hashToken(token)).catch(() => null);
    if (session && isSnowflake(session.userId)) userId = session.userId;
  }
  const error = err instanceof Error ? err : null;
  const reason = redact(describeError(err) ?? String(err));
  const where = `${context.routeType} ${context.routePath}`;
  const message = clipText(reason || "Unknown error", 500);
  await recordErrors(db, [
    {
      code: clipText(digest, 40),
      source: "web",
      level: "error",
      message,
      fingerprint: errorFingerprint("web", where, message),
      context: clipText(where, 120),
      guildId,
      userId,
      detail: clipText(
        JSON.stringify({
          method: request.method,
          path: redact(path),
          name: error?.name,
          stack: redact(error?.stack ?? "")
            .split("\n")
            .slice(0, 12)
            .join("\n"),
        }),
        4000,
      ),
      release: process.env.GARRISON_RELEASE ? clipText(process.env.GARRISON_RELEASE, 64) : null,
    },
  ]);
}
