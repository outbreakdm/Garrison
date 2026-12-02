import {
  type ActiveSwitch,
  type Db,
  listBlocks,
  listSwitches,
  pausedBy,
  type SwitchTarget,
} from "@garrison/db";

/**
 * Staff controls the bot obeys (docs/ROADMAP.md S5): paused areas and blocked servers and
 * people, read from the database every half minute and kept in memory, so checking one costs
 * nothing per command. Until the first read nothing is paused or blocked.
 */
export class Controls {
  private switches: ActiveSwitch[] = [];
  private users = new Set<string>();
  private guilds = new Set<string>();

  /** Read them again. Returns the blocked servers (the bot leaves any it's in). */
  async refresh(db: Db): Promise<Set<string>> {
    const [switches, blocks] = await Promise.all([listSwitches(db), listBlocks(db)]);
    this.switches = switches.map((s) => ({ area: s.area, guildId: s.guildId, reason: s.reason }));
    this.users = new Set(blocks.filter((b) => b.kind === "user").map((b) => b.targetId));
    this.guilds = new Set(blocks.filter((b) => b.kind === "guild").map((b) => b.targetId));
    return this.guilds;
  }

  /** For tests: set them directly. */
  set(switches: ActiveSwitch[], blocked: { users?: string[]; guilds?: string[] } = {}) {
    this.switches = switches;
    this.users = new Set(blocked.users ?? []);
    this.guilds = new Set(blocked.guilds ?? []);
  }

  paused(guildId: string | null, target: SwitchTarget): ActiveSwitch | null {
    return this.switches.length ? pausedBy(this.switches, guildId, target) : null;
  }

  userBlocked(userId: string) {
    return this.users.has(userId);
  }

  guildBlocked(guildId: string) {
    return this.guilds.has(guildId);
  }
}
