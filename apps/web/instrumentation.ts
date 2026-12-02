import type { Instrumentation } from "next";

/**
 * Server errors on the dashboard go to the staff error log (`error_events`, docs/ROADMAP.md S1)
 * under Next's digest, which the error card already shows people as "Reference". Best effort:
 * recording an error must never cause another one.
 */
export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  try {
    const digest =
      typeof err === "object" && err !== null && "digest" in err ? String(err.digest) : null;
    // redirect() and notFound() are how pages answer, not errors.
    if (!digest || /^NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR)/.test(digest)) return;
    // Server code runs on Node (the Cloudflare Worker too); this keeps it out of Edge bundles.
    if (process.env.NEXT_RUNTIME === "nodejs") {
      const { recordWebError } = await import("./lib/error-log");
      await recordWebError(err, digest, request, context);
    }
  } catch {
    // Nothing more to do: the console still has the error.
  }
};
