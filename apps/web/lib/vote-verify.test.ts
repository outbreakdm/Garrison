import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { verifySharedSecret, verifyTopggSignature } from "./vote-verify";

const SECRET = "whs_test_secret";
const body = JSON.stringify({ type: "vote.create", data: { id: "v1" } });
const sign = (t: number, b = body, secret = SECRET) =>
  `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${b}`).digest("hex")}`;

describe("vote webhook checks", () => {
  const now = 1_795_900_000_000;
  const t = Math.floor(now / 1000);

  it("accepts a fresh Top.gg signature over the exact body", () => {
    expect(verifyTopggSignature(SECRET, sign(t), body, now)).toBe(true);
  });

  it("refuses a changed body, another secret, an old time, or junk", () => {
    expect(verifyTopggSignature(SECRET, sign(t), `${body} `, now)).toBe(false);
    expect(verifyTopggSignature(SECRET, sign(t, body, "whs_other"), body, now)).toBe(false);
    expect(verifyTopggSignature(SECRET, sign(t - 10 * 60), body, now)).toBe(false);
    expect(verifyTopggSignature(SECRET, null, body, now)).toBe(false);
    expect(verifyTopggSignature(SECRET, "t=abc,v1=zz", body, now)).toBe(false);
  });

  it("matches a shared secret exactly", () => {
    expect(verifySharedSecret(SECRET, SECRET)).toBe(true);
    expect(verifySharedSecret(SECRET, `${SECRET}x`)).toBe(false);
    expect(verifySharedSecret(SECRET, null)).toBe(false);
  });
});
