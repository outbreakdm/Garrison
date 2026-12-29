import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Db } from "./client";
import { upsertGuild } from "./repo/guilds";
import {
  confirmMatch,
  createTournament,
  listMatches,
  reportMatch,
  signUpEntrant,
  startTournament,
} from "./repo/tournaments";
import { createTestDb } from "./testing";

let db: Db;
let exec: (sql: string) => Promise<unknown>;
let close: () => Promise<void>;
const G = "971";

beforeAll(async () => {
  ({ db, exec, close } = await createTestDb());
  await exec("SET ROLE garrison_bot");
  await upsertGuild(db, { id: G, name: "Cups" });
});
afterAll(() => close());

describe("tournaments, as garrison_bot", () => {
  it("draws a bracket, takes a captain's report, and confirms a winner", async () => {
    const cup = await createTournament(db, {
      guildId: G,
      channelId: "1",
      hostId: "9",
      title: "Friday 2s",
      kind: "teams",
      format: "single_elim",
    });
    expect(cup).toBeTruthy();
    if (!cup) return;
    expect((await signUpEntrant(db, cup.id, "11", "Alpha")).ok).toBe(true);
    expect((await signUpEntrant(db, cup.id, "12", "Bravo")).ok).toBe(true);
    const started = await startTournament(db, G, cup.id);
    expect(started.ok).toBe(true);
    const matches = await listMatches(db, cup.id);
    const open = matches.find((m) => m.status === "pending" && m.homeId && m.awayId);
    expect(open).toBeTruthy();
    if (!open?.homeId) return;
    const reported = await reportMatch(db, G, open.id, "11", open.homeId, false);
    expect(reported.ok).toBe(true);
    const confirmed = await confirmMatch(db, G, open.id, "9");
    expect(confirmed.ok).toBe(true);
    if (confirmed.ok) expect(confirmed.event.status).toBe("done");
  });
});
