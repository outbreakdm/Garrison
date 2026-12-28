import "server-only";
import { createDb, type Db, describeDbRole, roleProblem } from "@garrison/db";
import { cache } from "react";

/**
 * The dashboard's connection, as the least-privilege garrison_web role.
 *
 * - On Cloudflare Workers it comes from the Hyperdrive binding, and a new
 *   client is made per request: Workers can't reuse a connection across
 *   requests, and Hyperdrive does the pooling.
 * - Elsewhere (Docker, `next start`) one pooled client from WEB_DATABASE_URL is
 *   shared by the whole process.
 */

const onWorkers = () =>
  typeof navigator !== "undefined" && navigator.userAgent === "Cloudflare-Workers";

/**
 * Kept on globalThis, not in a module variable: `next dev` re-evaluates this module on every
 * hot reload, and each copy opened its own pool, so a day of editing left 90 idle connections
 * and the local database refused new ones. One pool per process, however often it reloads.
 */
const pool = globalThis as typeof globalThis & { __garrisonWebDb?: Db };

async function hyperdriveUrl(): Promise<string | undefined> {
  const { getCloudflareContext } = await import("@opennextjs/cloudflare");
  const env = getCloudflareContext().env as { HYPERDRIVE?: { connectionString: string } };
  return env.HYPERDRIVE?.connectionString;
}

const perRequest = cache(async (): Promise<Db> => {
  const url = (await hyperdriveUrl()) ?? process.env.WEB_DATABASE_URL;
  if (!url) throw new Error("No database: bind HYPERDRIVE or set WEB_DATABASE_URL.");
  // Five, as Cloudflare advises for postgres-js behind Hyperdrive: with one, a page's
  // Promise.all of queries ran one after another on the same connection. No type fetch: each
  // request's connections are new, and that query ran before every page's first real one
  // (6,783 times in 12 days, against about 2,000 page loads).
  return createDb(url, { max: 5, fetchTypes: false }).db;
});

/**
 * True once this isolate has confirmed the login is garrison_web. A boolean, not an in-flight
 * Promise: on Workers two cold-start requests must not share I/O from another request's context.
 * Until it is set, each request checks for itself. A failed check is retried on the next request.
 */
let roleOk = false;

/**
 * Fail closed, once per process or Worker isolate: refuse to serve if the
 * login isn't garrison_web, because the dashboard's write limits live in that
 * role's grants. A failed check is retried on the next request.
 */
async function checkRoleOnce(db: Db) {
  if (roleOk) return;
  const role = await describeDbRole(db);
  const problem = roleProblem(role, "garrison_web");
  if (problem) throw new Error(problem.replace("DATABASE_URL", "The dashboard's database login"));
  roleOk = true;
}

export async function getDb(): Promise<Db> {
  let db: Db;
  if (onWorkers()) db = await perRequest();
  else {
    const url = process.env.WEB_DATABASE_URL;
    if (!url) throw new Error("WEB_DATABASE_URL isn't set.");
    pool.__garrisonWebDb ??= createDb(url, { max: 5 }).db;
    db = pool.__garrisonWebDb;
  }
  await checkRoleOnce(db);
  return db;
}
