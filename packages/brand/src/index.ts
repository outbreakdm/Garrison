/**
 * Garrison brand constants shared by the bot, dashboard and marketing site.
 * Values mirror the Garrison design system (tokens.json). Keep them in sync.
 */

export const colors = {
  dark: {
    accent: "#d4ff3a",
    accentStrong: "#d4ff3a",
    accentInk: "#141a00",
    bg: "#0a0a0a",
    surface: "#171717",
    surfaceRaised: "#1f1f1f",
    line: "#262626",
    text: "#ededed",
    textMuted: "#a1a1a1",
    go: "#2bd99f",
    caution: "#ffb547",
    alert: "#ff6b6b",
    intel: "#5ab0ff",
    cobalt: "#7b93ff",
    orchid: "#df95f5",
    volt: "#d4ff3a",
    steel: "#a9bdd6",
  },
  light: {
    accent: "#4d6b00",
    accentStrong: "#4d6b00",
    accentInk: "#ffffff",
    bg: "#f3f3f5",
    surface: "#ffffff",
    surfaceRaised: "#f3f3f5",
    line: "#e2e3e8",
    text: "#121317",
    textMuted: "#5b5e69",
    go: "#0b7a57",
    caution: "#9a5b00",
    alert: "#c62828",
    intel: "#1f6fc5",
    cobalt: "#3c53d6",
    orchid: "#9437b5",
    volt: "#4d6b00",
    steel: "#4a5d75",
  },
} as const;

const hexToInt = (hex: string): number => Number.parseInt(hex.slice(1), 16);

/**
 * Discord embed bar colors. Volt marks a normal message; the status colors
 * mark moderation and alerts, and are never used for decoration.
 */
export const embedColors = {
  volt: hexToInt(colors.dark.accent),
  go: hexToInt(colors.dark.go),
  caution: hexToInt(colors.dark.caution),
  alert: hexToInt(colors.dark.alert),
  intel: hexToInt(colors.dark.intel),
} as const;

export type EmbedTone = keyof typeof embedColors;

export const fonts = {
  display: 'Archivo, system-ui, -apple-system, "Segoe UI", sans-serif',
  sans: 'Archivo, system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'Archivo, system-ui, -apple-system, "Segoe UI", sans-serif',
} as const;

/**
 * Each module has a themed name, kept only for URLs, code and search keywords,
 * and the plain label people see: the dashboard menu's name, and the module
 * name in the footer of the bot's messages.
 */
export const modules = {
  watch: { name: "Watch", plain: "Moderation" },
  gatehouse: { name: "Gatehouse", plain: "Security" },
  ledger: { name: "Ledger", plain: "Logs" },
  rally: { name: "Rally", plain: "Groups" },
  ops: { name: "Ops", plain: "Raids" },
  barracks: { name: "Barracks", plain: "Game accounts" },
  ranks: { name: "Ranks", plain: "Leveling" },
  insignia: { name: "Insignia", plain: "Role menus" },
  herald: { name: "Herald", plain: "Welcome" },
  dispatch: { name: "Dispatch", plain: "Messages" },
  parley: { name: "Parley", plain: "Tickets" },
  beacon: { name: "Beacon", plain: "Stream alerts" },
  spoils: { name: "Spoils", plain: "Giveaways" },
  honors: { name: "Honors", plain: "Starboard" },
  forum: { name: "Forum", plain: "Suggestions" },
  quartermaster: { name: "Quartermaster", plain: "AI assistant" },
  treasury: { name: "Treasury", plain: "Economy" },
} as const;

export type ModuleKey = keyof typeof modules;

export const brand = {
  name: "Garrison",
  tagline: "Guard the gate. Rally the squad.",
  oneLiner:
    "Run your Discord server from one dashboard: moderation, anti-raid, logs, tickets, LFG and raids, and an AI server builder. Everything a server needs to stay safe is free.",
  /** The Garrison support server on Discord: linked from error replies, /health and the website. */
  supportUrl: "https://discord.gg/q3F9qkHS4U",
} as const;

/** Ledger event types and their labels, shared by bot embeds and the dashboard filter. */
export const ledgerTypeLabels: Record<string, string> = {
  member_join: "Joined",
  member_leave: "Left",
  member_kick: "Kick",
  member_ban: "Ban",
  member_unban: "Unban",
  member_roles: "Roles",
  member_timeout: "Timeout",
  member_timeout_end: "Timeout removed",
  member_nick: "Nickname",
  channel_create: "Channel created",
  channel_delete: "Channel deleted",
  channel_update: "Channel edited",
  channel_permissions: "Channel permissions",
  role_create: "Role created",
  role_delete: "Role deleted",
  role_update: "Role edited",
  invite_create: "Invite created",
  invite_delete: "Invite deleted",
  webhook_create: "Webhook created",
  webhook_delete: "Webhook deleted",
  bot_add: "Bot added",
  server_update: "Server edited",
  message_delete: "Message deleted",
  message_edit: "Message edited",
  message_delete_by_mod: "Message removed",
  message_bulk_delete: "Bulk delete",
  voice_join: "Voice join",
  voice_leave: "Voice leave",
  voice_switch: "Voice switch",
  voice_disconnect: "Voice disconnect",
  voice_move: "Voice move",
};

/**
 * The Discord permissions Garrison asks for when invited: exactly what its
 * modules use, never Administrator. Bit values from Discord's documentation;
 * a bot test checks this equals the set /health verifies.
 */
const bit = (n: number) => 1n << BigInt(n);
export const inviteSettings = {
  scopes: "bot applications.commands",
  permissions:
    bit(1) | // Kick Members
    bit(2) | // Ban Members
    bit(4) | // Manage Channels
    bit(5) | // Manage Server
    bit(7) | // View Audit Log
    bit(10) | // View Channel
    bit(11) | // Send Messages
    bit(13) | // Manage Messages
    bit(14) | // Embed Links
    bit(16) | // Read Message History
    bit(20) | // Connect
    bit(24) | // Move Members (voice rooms: move a member into the room they just made)
    bit(26) | // Change Nickname
    bit(28) | // Manage Roles
    bit(29) | // Manage Webhooks (ticket replies from the dashboard, under the staff member's name)
    bit(40) | // Moderate Members
    // The AI assistant gives new roles and channels these member permissions, and Discord
    // only lets a bot grant what it holds itself (QM_ROLE_PERMISSIONS, read-only rules).
    bit(6) | // Add Reactions
    bit(9) | // Video
    bit(15) | // Attach Files
    bit(18) | // Use External Emojis
    bit(21) | // Speak
    bit(25) | // Use Voice Activity
    bit(35) | // Create Public Threads
    bit(37) | // Use External Stickers
    bit(38), // Send Messages in Threads
} as const;

/** True only when the owner has turned the post-install dashboard redirect on. */
export function installRedirectEnabled(flag: string | undefined) {
  return flag === "1" || flag === "true";
}

/**
 * Where Discord sends the owner after Guild Install. Off unless DISCORD_INSTALL_REDIRECT is
 * on, so invite links keep working until APP_URL/auth/installed is registered.
 */
export function installRedirectUri(appUrl: string | undefined, flag?: string) {
  if (!installRedirectEnabled(flag) || !appUrl) return undefined;
  try {
    return `${new URL(appUrl).origin}/auth/installed`;
  } catch {
    return undefined;
  }
}

export function inviteUrl(clientId: string, guildId?: string, redirectUri?: string) {
  const params = new URLSearchParams({
    client_id: clientId,
    scope: inviteSettings.scopes,
    permissions: inviteSettings.permissions.toString(),
    integration_type: "0",
  });
  if (guildId) {
    params.set("guild_id", guildId);
    params.set("disable_guild_select", "true");
  }
  // Bot install does not require a redirect. When one is registered, Discord sends the
  // owner back with guild_id so the dashboard can open that server's Overview.
  if (redirectUri) params.set("redirect_uri", redirectUri);
  return `https://discord.com/oauth2/authorize?${params}`;
}

/**
 * Game accounts Barracks understands. `discord` ones arrive through the
 * member's Discord Connections; the rest are linked directly.
 */
export const linkProviders = {
  steam: { label: "Steam", via: "discord" },
  battlenet: { label: "Battle.net", via: "discord" },
  riotgames: { label: "Riot Games", via: "discord" },
  leagueoflegends: { label: "League of Legends", via: "discord" },
  xbox: { label: "Xbox", via: "discord" },
  playstation: { label: "PlayStation", via: "discord" },
  epicgames: { label: "Epic Games", via: "discord" },
  bungie: { label: "Bungie", via: "discord" },
  roblox: { label: "Roblox", via: "discord" },
  twitch: { label: "Twitch", via: "discord" },
  osrs: { label: "Old School RuneScape", via: "claimed" },
  rs3: { label: "RuneScape", via: "claimed" },
  wow: { label: "World of Warcraft", via: "battlenet" },
} as const;

export type LinkProvider = keyof typeof linkProviders;
export const discordConnectionProviders = Object.entries(linkProviders)
  .filter(([, p]) => p.via === "discord")
  .map(([key]) => key);
