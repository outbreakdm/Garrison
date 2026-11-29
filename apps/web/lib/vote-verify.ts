import { createHmac } from "node:crypto";
import { safeEqual } from "./security";

/**
 * Whether a Top.gg webhook (v1) really came from Top.gg: `x-topgg-signature: t=<unix>,v1=<hex>`
 * is the HMAC-SHA256 of `<t>.<raw body>` with the webhook secret, sent in the last 5 minutes
 * (so an old one can't be replayed). Pure but for the clock.
 */
export function verifyTopggSignature(
  secret: string,
  header: string | null,
  body: string,
  now = Date.now(),
) {
  if (!header) return false;
  const parts = new Map(
    header.split(",").map((p) => {
      const at = p.indexOf("=");
      return [p.slice(0, at).trim(), p.slice(at + 1).trim()] as const;
    }),
  );
  const t = parts.get("t") ?? "";
  const v1 = parts.get("v1") ?? "";
  if (!/^\d{9,11}$/.test(t) || !/^[0-9a-f]{64}$/i.test(v1)) return false;
  if (Math.abs(now - Number(t) * 1000) > 5 * 60_000) return false;
  const expected = createHmac("sha256", secret).update(`${t}.${body}`).digest("hex");
  return safeEqual(expected, v1.toLowerCase());
}

/** The older webhooks (Top.gg v0, discordbotlist.com) send the shared secret as Authorization. */
export function verifySharedSecret(secret: string, header: string | null) {
  return !!header && safeEqual(secret, header);
}
