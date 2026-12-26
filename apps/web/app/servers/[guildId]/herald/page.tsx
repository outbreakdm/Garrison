import { entitlements, getGuildPlan, getOverview, getWelcome } from "@garrison/db";
import type { Metadata } from "next";
import { getDb } from "@/lib/db";
import { botTopPosition, listGuildRoles, listTextChannels, memberNow } from "@/lib/discord";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import { WelcomeFlow } from "./WelcomeFlow";

export const metadata: Metadata = { title: "Welcome" };

export default async function WelcomePage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild, session } = await requireGuildAccess(guildId, "herald");
  const db = await getDb();
  const [w, plan, channels, roles, botTop, overview, me] = await Promise.all([
    getWelcome(db, guild.id),
    getGuildPlan(db, guild.id),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    botTopPosition(guild.id),
    getOverview(db, guild.id),
    // Already asked of Discord for the access check (cached): the preview's new member.
    memberNow(guild.id, session.userId).catch(() => null),
  ]);
  const verifyId = overview.gatehouse?.verifyRoleId;

  return (
    <WelcomeFlow
      guildId={guild.id}
      saved={w}
      ent={entitlements(plan)}
      channels={channels.map((c) => ({ id: c.id, name: c.name }))}
      roles={roles.map((r) => ({
        id: r.id,
        name: r.name,
        safe: !r.managed && !isDangerousRole(r.permissions),
        above: botTop !== null && r.position >= botTop,
      }))}
      verifyRole={(verifyId && roles.find((r) => r.id === verifyId)?.name) || null}
      sample={{
        name: me?.name ?? session.username,
        server: guild.name,
        avatar: me?.avatar ?? null,
      }}
    />
  );
}
