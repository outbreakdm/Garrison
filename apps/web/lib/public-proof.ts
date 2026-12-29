import "server-only";
import { publicMetrics } from "./public-metrics";

/** Show counts once Garrison is in this many servers, or this many members. */
export const PROOF_SERVERS = 10;
export const PROOF_MEMBERS = 500;

export interface PublicProof {
  servers: number | null;
  members: number | null;
  voteUrl: string | null;
}

/**
 * Landing-page social proof. Hidden unless a Top.gg listing is configured or the real
 * counts pass the threshold. Never invents numbers: missing counts stay null.
 */
export async function publicProof(): Promise<PublicProof | null> {
  const clientId = process.env.DISCORD_CLIENT_ID?.trim() ?? "";
  const topgg = Boolean(
    process.env.TOPGG_TOKEN?.trim() || process.env.TOPGG_WEBHOOK_SECRET?.trim(),
  );
  const voteUrl = topgg && /^\d+$/.test(clientId) ? `https://top.gg/bot/${clientId}/vote` : null;
  const metrics = await publicMetrics();
  const servers = metrics?.guildCount != null && metrics.guildCount > 0 ? metrics.guildCount : null;
  const members =
    metrics?.memberCount != null && metrics.memberCount > 0 ? metrics.memberCount : null;
  const countsReady =
    (servers !== null && servers >= PROOF_SERVERS) ||
    (members !== null && members >= PROOF_MEMBERS);
  if (!voteUrl && !countsReady) return null;
  return {
    servers: countsReady || voteUrl ? servers : null,
    members: countsReady || voteUrl ? members : null,
    voteUrl,
  };
}
