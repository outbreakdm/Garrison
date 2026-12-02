import "server-only";
import { recordWebhook, type WebhookSource } from "@garrison/db";
import { after } from "next/server";
import { getDb } from "./db";

/**
 * Wrap a webhook route so every delivery counts toward /staff/system (`webhook_health`,
 * docs/ROADMAP.md S4): a 2xx or 3xx answer is good, anything else (or a throw) is bad, with the
 * status as the reason. Recorded after the response, so the sender never waits on it.
 */
export function watchWebhook(
  source: WebhookSource,
  handler: (request: Request) => Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    let response: Response;
    try {
      response = await handler(request);
    } catch (error) {
      after(async () => {
        const note = error instanceof Error ? error.message : "threw";
        await recordWebhook(await getDb(), source, false, `Error: ${note}`);
      });
      throw error;
    }
    const ok = response.status < 400;
    const note = ok ? undefined : `${response.status} ${response.statusText || ""}`.trim();
    after(async () => {
      await recordWebhook(await getDb(), source, ok, note);
    });
    return response;
  };
}
