import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import { queueDashboardAction } from "./actions";
import { upsertGuild } from "./guilds";
import { isStaff } from "./plans";
import {
  findServers,
  getStaffPerson,
  getStaffServer,
  listStaffAudit,
  listSupplyGrants,
  recordStaffAudit,
  staffCancelAction,
  staffGrantSupplies,
  staffRetryAction,
  topAiSpenders,
} from "./staff";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const as = async (role: string) => {
  await exec("RESET ROLE");
  await exec(`SET ROLE ${role}`);
};
const refused = (q: PromiseLike<unknown>) =>
  Promise.resolve(q).then(
    () => "",
    (e: Error & { cause?: Error }) => `${e.message} ${e.cause?.message ?? ""}`,
  );
const G = "200000000000000107";
const STAFF = "300000000000000107";
const USER = "300000000000000108";

describe("staff tools S2 (migration 0107)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await as("garrison_bot");
    await upsertGuild(db, { id: G, name: "Iron_Wolves 100%" });
    await upsertGuild(db, { id: "200000000000000117", name: "Quiet Hollow" });
    await as("postgres");
    await exec(`INSERT INTO platform_staff (user_id) VALUES ('${STAFF}')`);
  });
  afterAll(() => close());

  it("the bot can tell who is staff, and can't change the list", async () => {
    await as("garrison_bot");
    expect(await isStaff(db, STAFF)).toBe(true);
    expect(await isStaff(db, USER)).toBe(false);
    expect(await refused(exec(`INSERT INTO platform_staff (user_id) VALUES ('${USER}')`))).toMatch(
      /permission denied/,
    );
  });

  it("finds servers by ID or by part of the name, wildcards taken literally", async () => {
    await as("garrison_web");
    expect((await findServers(db, G)).map((s) => s.id)).toEqual([G]);
    expect((await findServers(db, "wolves")).map((s) => s.id)).toEqual([G]);
    expect(await findServers(db, "%")).toHaveLength(1);
    expect(await findServers(db, "_")).toHaveLength(1);
    expect((await getStaffServer(db, G))?.name).toBe("Iron_Wolves 100%");
    expect(await getStaffServer(db, "200000000000000999")).toBeNull();
  });

  it("the audit is written and read by the dashboard, and edited by nobody", async () => {
    await as("garrison_web");
    await recordStaffAudit(db, {
      staffId: STAFF,
      staffName: "taner",
      action: "view",
      targetKind: "guild",
      targetId: G,
    });
    await recordStaffAudit(db, {
      staffId: STAFF,
      staffName: "taner",
      action: "undo_setting",
      targetKind: "guild",
      targetId: G,
      detail: "x".repeat(5000),
    });
    expect(await listStaffAudit(db, { targetKind: "guild", targetId: G })).toHaveLength(2);
    const writes = await listStaffAudit(db, { writesOnly: true });
    expect(writes.map((w) => w.action)).toEqual(["undo_setting"]);
    expect(writes[0]?.detail).toHaveLength(1000);
    expect(await refused(exec("DELETE FROM staff_audit"))).toMatch(/permission denied/);
    expect(await refused(exec("UPDATE staff_audit SET action = 'x'"))).toMatch(/permission denied/);
    await as("garrison_bot");
    expect(await refused(exec("SELECT * FROM staff_audit"))).toMatch(/permission denied/);
  });

  it("only staff cancel a stuck request, and only one still waiting or running", async () => {
    await as("garrison_web");
    const queued = await queueDashboardAction(
      db,
      G,
      { id: USER, name: "brakk" },
      {
        kind: "run_health",
        payload: {},
      },
    );
    if (!queued.ok) throw new Error("not queued");
    expect(await refused(staffCancelAction(db, USER, queued.action.id))).toMatch(/not staff/);
    expect(await staffCancelAction(db, STAFF, queued.action.id)).toBe(true);
    expect(await staffCancelAction(db, STAFF, queued.action.id)).toBe(false);

    // A failed request goes again as it was, from the same person.
    const copy = await staffRetryAction(db, G, queued.action.id);
    expect(copy).toBeTruthy();
    const rows = (await db.execute(
      sql.raw(`SELECT kind, requested_by_id, status FROM dashboard_actions WHERE id = '${copy}'`),
    )) as unknown as { rows?: unknown[] } | unknown[];
    const row = (Array.isArray(rows) ? rows[0] : rows.rows?.[0]) as Record<string, string>;
    expect(row).toMatchObject({ kind: "run_health", requested_by_id: USER, status: "pending" });
    // Not a pending one, and not in another server.
    expect(await staffRetryAction(db, G, String(copy))).toBeNull();
    expect(await staffRetryAction(db, "200000000000000117", queued.action.id)).toBeNull();
  });
});

describe("staff tools S3 (migration 0108)", () => {
  let t: Awaited<ReturnType<typeof createTestDb>>;
  const as3 = async (role: string) => {
    await t.exec("RESET ROLE");
    await t.exec(`SET ROLE ${role}`);
  };
  beforeAll(async () => {
    t = await createTestDb();
    await as3("garrison_bot");
    await upsertGuild(t.db, { id: G, name: "Iron Wolves" });
    await as3("postgres");
    await t.exec(`INSERT INTO platform_staff (user_id) VALUES ('${STAFF}')`);
    await t.exec(`
      INSERT INTO ai_usage (guild_id, feature, requested_by, model, reserved_micros, cost_micros, supplies, created_at)
      VALUES ('${G}', 'qm_plan', '${USER}', 'm', 1000, 250000, 3, now()),
             ('${G}', 'qm_plan', '${USER}', 'm', 1000, 500000, 3, now()),
             ('${G}', 'qm_plan', '${USER}', 'm', 1000, 900000, 3, now() - interval '40 days')`);
    await t.exec(`
      INSERT INTO web_sessions (token_hash, user_id, username, expires_at)
      VALUES ('h1', '${USER}', 'brakk', now() + interval '1 day'),
             ('h2', '${USER}', 'brakk_old', now() - interval '1 day')`);
    await t.exec(`
      INSERT INTO settings_changes (guild_id, module, changes, user_id, username)
      VALUES ('${G}', 'watch', '{}', '${USER}', 'brakk')`);
  });
  afterAll(() => t.close());

  it("only staff give supplies, 1 to 1,000, to a server Garrison knows", async () => {
    await as3("garrison_web");
    const id = await staffGrantSupplies(t.db, STAFF, G, 50);
    expect(id).toBeTruthy();
    const grants = await listSupplyGrants(t.db, G);
    expect(grants[0]).toMatchObject({
      pack: "staff",
      supplies: 50,
      amountCents: 0,
      boughtBy: STAFF,
    });
    expect(await refused(staffGrantSupplies(t.db, USER, G, 50))).toMatch(/not staff/);
    expect(await refused(staffGrantSupplies(t.db, STAFF, G, 0))).toMatch(/1 to 1000/);
    expect(await refused(staffGrantSupplies(t.db, STAFF, G, 1001))).toMatch(/1 to 1000/);
    expect(await refused(staffGrantSupplies(t.db, STAFF, "200000000000000999", 5))).toMatch(
      /unknown server/,
    );
    // The dashboard still can't write grants itself.
    expect(
      await refused(
        t.exec(
          `INSERT INTO supply_grants (guild_id, pack, supplies, amount_cents, stripe_session_id, expires_at) VALUES ('${G}', 'staff', 5, 0, 'x', now())`,
        ),
      ),
    ).toMatch(/permission denied/);
  });

  it("adds up AI spend per server since a date", async () => {
    await as3("garrison_web");
    const top = await topAiSpenders(t.db, new Date(Date.now() - 30 * 86_400_000));
    expect(top).toEqual([
      { guildId: G, name: "Iron Wolves", dollars: 0.75, calls: 2, supplies: 6 },
    ]);
  });

  it("shows what Garrison holds about a person, without token hashes", async () => {
    await as3("garrison_web");
    const person = await getStaffPerson(t.db, USER);
    expect(person.username).toBe("brakk");
    expect(person.sessions.map((x) => x.live)).toContain(true);
    expect(person.sessions.map((x) => x.live)).toContain(false);
    expect(JSON.stringify(person)).not.toContain("h1");
    expect(person.servers).toMatchObject([{ guildId: G, name: "Iron Wolves", changes: 1 }]);
  });
});
