/** Discord permission math, mirrored from Discord's rules. Pure, so it's testable. */

export const ADMINISTRATOR = 1n << 3n;

export interface GuildSnapshot {
  ownerId: string;
  everyoneRoleId: string;
  roles: { id: string; permissions: string }[];
}

/** A member's server-wide permissions: @everyone plus each of their roles; the owner has everything. */
export function memberPermissions(
  guild: GuildSnapshot,
  userId: string,
  memberRoleIds: string[],
): bigint {
  if (userId === guild.ownerId) return ~0n;
  const byId = new Map(guild.roles.map((r) => [r.id, BigInt(r.permissions)]));
  let perms = byId.get(guild.everyoneRoleId) ?? 0n;
  for (const id of memberRoleIds) perms |= byId.get(id) ?? 0n;
  return perms;
}

/**
 * Who runs a server's dashboard: its owner (memberPermissions gives them everything) and anyone
 * with Administrator. Manage Server alone isn't enough (since 2026-12-26): a manager can still
 * share the dashboard with them under Settings → Access. The bot holds dashboard requests to the
 * same rule (apps/bot dashboard/actions.ts `requester`).
 */
export const canManage = (perms: bigint) => (perms & ADMINISTRATOR) !== 0n;

/**
 * Permissions that let one account wreck a server (same set as the bot's
 * anti-nuke). A level reward must never carry any of them.
 */
export const DANGEROUS_PERMISSIONS =
  (1n << 3n) | // Administrator
  (1n << 5n) | // Manage Server
  (1n << 28n) | // Manage Roles
  (1n << 4n) | // Manage Channels
  (1n << 29n) | // Manage Webhooks
  (1n << 2n) | // Ban Members
  (1n << 1n) | // Kick Members
  (1n << 17n); // Mention Everyone

export function isDangerousRole(permissions: string) {
  try {
    return (BigInt(permissions) & DANGEROUS_PERMISSIONS) !== 0n;
  } catch {
    return true;
  }
}
