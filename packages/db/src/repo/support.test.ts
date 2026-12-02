import { sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "../client";
import { createTestDb } from "../testing";
import { markGuildLeft, upsertGuild } from "./guilds";
import {
  addStaffNote,
  deleteStaffReply,
  listStaffNotes,
  listStaffReplies,
  saveStaffReply,
  staffEraseGuild,
} from "./support";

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
const count = async (query: string) => {
  const r = (await db.execute(sql.raw(query))) as unknown as
    | { n: number }[]
    | { rows: { n: number }[] };
  return Number((Array.isArray(r) ? r : r.rows)[0]?.n);
};
const STAFF = "300000000000000120";
const G = "200000000000000120";
const OTHER = "200000000000000121";

describe("staff support workflow (migration 0111)", () => {
  beforeAll(async () => {
    ({ db, exec, close } = await createTestDb());
    await exec(`INSERT INTO platform_staff (user_id) VALUES ('${STAFF}')`);
    await as("garrison_bot");
    await upsertGuild(db, { id: G, name: "Iron Wolves" });
    await upsertGuild(db, { id: OTHER, name: "Quiet Hollow" });
    await as("postgres");
    for (const g of [G, OTHER])
      await exec(`
        UPDATE watch_settings SET appeal_text = 'Write to us' WHERE guild_id = '${g}';
        INSERT INTO settings_changes (guild_id, module, changes, user_id, username)
          VALUES ('${g}', 'watch', '{}', '1', 'a');
        INSERT INTO mod_cases (guild_id, case_number, action, target_id, target_tag, moderator_id, moderator_tag, reason)
          VALUES ('${g}', 1, 'warn', '5', 'x', '1', 'a', 'spam');
        INSERT INTO guild_plans (guild_id, plan, source, granted_by) VALUES ('${g}', 'pro', 'comp', '${STAFF}');
        INSERT INTO supply_grants (guild_id, pack, supplies, amount_cents, stripe_session_id, expires_at)
          VALUES ('${g}', 'vote', 10, 0, 'vote:${g}', now() + interval '30 days');
        INSERT INTO error_events (code, source, level, message, fingerprint, guild_id)
          VALUES ('AAAAAA', 'bot', 'error', 'x', 'f', '${g}');`);
  });
  afterAll(() => close());

  it("keeps notes (never edited) and saved replies, starting with a few", async () => {
    await as("garrison_web");
    expect((await listStaffReplies(db)).length).toBeGreaterThanOrEqual(5);
    await addStaffNote(db, {
      targetKind: "guild",
      targetId: G,
      body: "Role order fixed on Dec 2",
      staffId: STAFF,
      staffName: "taner",
    });
    expect((await listStaffNotes(db, "guild", G)).map((n) => n.body)).toEqual([
      "Role order fixed on Dec 2",
    ]);
    expect(await refused(exec("UPDATE staff_notes SET body = 'x'"))).toMatch(/permission denied/);
    await saveStaffReply(db, { title: "Zed", body: "Hi", helpUrl: null, updatedBy: STAFF });
    const zed = (await listStaffReplies(db)).find((r) => r.title === "Zed");
    if (!zed) throw new Error("no reply");
    await saveStaffReply(db, {
      id: zed.id,
      title: "Zed",
      body: "Hello",
      helpUrl: "/x",
      updatedBy: STAFF,
    });
    expect((await listStaffReplies(db)).find((r) => r.id === zed.id)?.body).toBe("Hello");
    await deleteStaffReply(db, zed.id);
    expect((await listStaffReplies(db)).some((r) => r.id === zed.id)).toBe(false);
    await as("garrison_bot");
    expect(await refused(exec("SELECT * FROM staff_notes"))).toMatch(/permission denied/);
  });

  it("erases a server only once Garrison left, keeping payment records", async () => {
    await as("garrison_web");
    expect(await refused(staffEraseGuild(db, "1", G))).toMatch(/not staff/);
    expect(await refused(staffEraseGuild(db, STAFF, G))).toMatch(/still in that server/);
    await as("garrison_bot");
    await markGuildLeft(db, G);
    await as("garrison_web");
    expect(await staffEraseGuild(db, STAFF, G)).toBeGreaterThanOrEqual(4);

    await as("postgres");
    const left = (t: string, g = G) =>
      count(`SELECT count(*)::int AS n FROM ${t} WHERE guild_id = '${g}'`);
    expect(await left("watch_settings")).toBe(0);
    expect(await left("settings_changes")).toBe(0);
    expect(await left("mod_cases")).toBe(0);
    expect(await left("error_events")).toBe(0);
    expect(await left("guild_plans")).toBe(1);
    expect(await left("supply_grants")).toBe(1);
    expect(
      await count(
        `SELECT count(*)::int AS n FROM guilds WHERE id = '${G}' AND name = 'Erased server'`,
      ),
    ).toBe(1);
    // Another server is untouched.
    expect(await left("watch_settings", OTHER)).toBe(1);
    expect(await left("mod_cases", OTHER)).toBe(1);
  });

  it("won't erase a server that pays through Stripe", async () => {
    await as("postgres");
    await exec(`UPDATE guild_plans SET source = 'stripe' WHERE guild_id = '${OTHER}'`);
    await exec(`UPDATE guilds SET left_at = now() WHERE id = '${OTHER}'`);
    await as("garrison_web");
    expect(await refused(staffEraseGuild(db, STAFF, OTHER))).toMatch(/pays through Stripe/);
  });
});
