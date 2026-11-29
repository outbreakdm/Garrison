import { parseDblVote, recordVote } from "@garrison/db";
import { getDb } from "@/lib/db";
import { env } from "@/lib/env";
import { verifySharedSecret } from "@/lib/vote-verify";

/**
 * discordbotlist.com's vote webhook: the secret set on the listing comes back as
 * Authorization (DBL_WEBHOOK_SECRET); anything else is a 403. It names only the voter, so the
 * bot pays the reward in the server where they last opened /vote.
 */
export async function POST(request: Request) {
  const secret = env().DBL_WEBHOOK_SECRET;
  if (!secret) return new Response("Not set up", { status: 404 });
  if (!verifySharedSecret(secret, request.headers.get("authorization")))
    return new Response("Forbidden", { status: 403 });
  const body = await request.text();
  if (body.length > 20_000) return new Response("Too large", { status: 413 });
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }
  const vote = parseDblVote(parsed);
  if (vote) await recordVote(await getDb(), vote);
  return new Response(null, { status: 200 });
}
