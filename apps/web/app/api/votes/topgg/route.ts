import { parseTopggVote, recordVote } from "@garrison/db";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { verifySharedSecret, verifyTopggSignature } from "@/lib/vote-verify";
import { watchWebhook } from "@/lib/webhooks";

/**
 * Top.gg's vote webhook. Signed v1 webhooks (`x-topgg-signature`) and the older v0 ones (the
 * secret as Authorization) both count, checked against TOPGG_WEBHOOK_SECRET; anything else is
 * a 403. The vote is recorded once (a retry is a no-op) and answered at once, since Top.gg
 * stops retrying after a few seconds; the bot pays the reward on its next sweep.
 */
async function receive(request: Request): Promise<Response> {
  const secret = env().TOPGG_WEBHOOK_SECRET;
  if (!secret) return new Response("Not set up", { status: 404 });
  const body = await request.text();
  if (body.length > 20_000) return new Response("Too large", { status: 413 });
  const signature = request.headers.get("x-topgg-signature");
  const ok = signature
    ? verifyTopggSignature(secret, signature, body)
    : verifySharedSecret(secret, request.headers.get("authorization"));
  if (!ok) return new Response("Forbidden", { status: 403 });
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  // Tests from Top.gg's page and other events are answered but not recorded.
  const vote = parseTopggVote(parsed);
  if (vote) await recordVote(await getDb(), vote);
  return new Response(null, { status: 204 });
}

/** Every delivery counts toward /staff/system (lib/webhooks.ts). */
export const POST = watchWebhook("topgg", receive);
