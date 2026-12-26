import {
  countWorkflowRuns,
  entitlements,
  getGuildPlan,
  getOpsTimezone,
  getWorkflows,
  listWorkflowRuns,
  readManySettings,
  readWorkflows,
  WORKFLOW_LIMITS,
  workflowLimit,
} from "@garrison/db";
import type { Metadata } from "next";
import { formatShort } from "@/components/format";
import { getDb } from "@/lib/db";
import { listGuildRoles, listTextChannels } from "@/lib/discord";
import { isDangerousRole } from "@/lib/permissions";
import { requireGuildAccess } from "@/lib/session";
import type { Needs } from "./draft";
import { WorkflowBuilder } from "./WorkflowBuilder";

export const metadata: Metadata = { title: "Workflows" };

export default async function WorkflowsPage({ params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const { guild } = await requireGuildAccess(guildId, "workflows");
  const db = await getDb();
  const week = new Date(Date.now() - 7 * 86_400_000);
  const [raw, plan, runs, counts, channels, roles, settings, tz] = await Promise.all([
    getWorkflows(db, guild.id),
    getGuildPlan(db, guild.id),
    listWorkflowRuns(db, guild.id, 50),
    countWorkflowRuns(db, guild.id, week),
    listTextChannels(guild.id).catch(() => []),
    listGuildRoles(guild.id).catch(() => []),
    readManySettings(db, guild.id, ["ops", "gatehouse", "ranks"]),
    getOpsTimezone(db, guild.id),
  ]);
  const ent = entitlements(plan);

  // What some events wait for, said on the start card, so none looks on but never runs.
  const needs: Needs = {};
  if (!ent["ops.attendance"])
    needs.raid_missed = "Garrison only knows who missed a raid with attendance, part of Pro.";
  else if (settings.get("ops")?.trackAttendance !== true)
    needs.raid_missed = "Turn on attendance under Groups and raids, or Garrison can't tell.";
  if (!settings.get("gatehouse")?.verifyRoleId)
    needs.member_verified = "Verification is off. Set it up under Security first.";
  if (settings.get("ranks")?.enabled !== true)
    needs.level_reached = "Leveling is off, so nobody reaches a level.";

  return (
    <WorkflowBuilder
      guildId={guild.id}
      server={guild.name}
      flows={readWorkflows(raw)}
      limit={workflowLimit(ent)}
      max={WORKFLOW_LIMITS.max}
      counts={Object.fromEntries([...counts].map(([id, c]) => [id, c.runs]))}
      runs={runs.map((r) => ({
        id: String(r.id),
        workflowId: r.workflowId,
        workflowName: r.workflowName,
        username: r.username,
        problem: r.problem,
        when: formatShort(r.createdAt, tz),
      }))}
      places={{
        channels: channels.map((c) => ({ id: c.id, name: c.name })),
        roles: roles.map((r) => ({
          id: r.id,
          name: r.name,
          safe: !r.managed && !isDangerousRole(r.permissions),
        })),
      }}
      needs={needs}
    />
  );
}
