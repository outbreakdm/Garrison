/** Members between two reward levels: who holds which role, at a glance. */
export interface LevelBand {
  from: number;
  /** The band's last level; null for the top one, which has no end. */
  to: number | null;
  /** The reward a member reaching this band gets; null below the first. */
  roleId: string | null;
  members: number;
}

/** Where bands start when no level gives a role. */
const PLAIN = [0, 5, 10, 20, 30, 50];

/**
 * Members with XP counted by level, folded into bands that start at each reward level (or at
 * round levels when there are no rewards, leaving out the empty ones above the top member).
 */
export function levelBands(
  counts: { level: number; members: number }[],
  rewards: { level: number; roleId: string | null }[],
): LevelBand[] {
  const role = new Map(rewards.map((r) => [r.level, r.roleId]));
  const top = Math.max(0, ...counts.map((c) => c.level));
  const starts = rewards.length
    ? [...new Set([0, ...rewards.map((r) => r.level)])].sort((a, b) => a - b)
    : PLAIN.filter((l) => l <= top);
  return starts.map((from, i) => {
    const next = starts[i + 1];
    return {
      from,
      to: next === undefined ? null : next - 1,
      roleId: role.get(from) ?? null,
      members: counts
        .filter((c) => c.level >= from && (next === undefined || c.level < next))
        .reduce((n, c) => n + c.members, 0),
    };
  });
}

/** "Levels 5 to 14", "Level 4", "Level 60 and up". */
export const bandName = (b: LevelBand) =>
  b.to === null
    ? `Level ${b.from} and up`
    : b.to === b.from
      ? `Level ${b.from}`
      : `Levels ${b.from} to ${b.to}`;
