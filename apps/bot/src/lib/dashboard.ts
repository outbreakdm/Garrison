import { ButtonBuilder, ButtonStyle } from "discord.js";

/** Dashboard URL for a server page, or null when the bot has no APP_URL. */
export function dashboardUrl(
  appUrl: string | undefined,
  guildId: string,
  path = "",
): string | null {
  if (!appUrl) return null;
  const base = appUrl.replace(/\/$/, "");
  if (!/^https?:\/\//.test(base)) return null;
  return `${base}/servers/${guildId}${path}`;
}

/** Link button to a dashboard page. Left out when the bot has no dashboard address. */
export function dashboardButton(
  appUrl: string | undefined,
  guildId: string,
  path: string,
  label = "Open dashboard",
) {
  const url = dashboardUrl(appUrl, guildId, path);
  if (!url) return null;
  return new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
}
