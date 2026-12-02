"use server";

import {
  queueDashboardAction,
  staffCancelAction,
  staffGrantSupplies,
  staffRetryAction,
  undoSettingsChange,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { wakeBot } from "@/lib/bot";
import { isSnowflake } from "@/lib/security";
import { auditAction, staffActor } from "@/lib/staff";

/**
 * Staff actions on one server, from /staff/servers/[guildId]. Each checks the session and
 * staff here (a Server Action is a public POST endpoint), writes the staff audit, and goes
 * back to the server page with what happened.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function ids(form: FormData) {
  const guildId = String(form.get("guildId") ?? "");
  const id = String(form.get("id") ?? "");
  return { guildId: isSnowflake(guildId) ? guildId : null, id: UUID.test(id) ? id : null };
}

const back = (guildId: string, done: string, anchor: string) =>
  redirect(`/staff/servers/${guildId}?done=${done}#${anchor}`);

/** Ask the bot to run the server's health check now (as staff: no member checks). */
export async function staffRunHealthAction(form: FormData) {
  const { guildId } = ids(form);
  if (!guildId) redirect("/staff");
  const { session, db } = await staffActor(`/staff/servers/${guildId}`);
  const queued = await queueDashboardAction(
    db,
    guildId,
    { id: session.userId, name: `${session.username} (Garrison staff)` },
    { kind: "staff_health", payload: {} },
  );
  await auditAction(session, "run_health", "guild", guildId);
  if (queued.ok) wakeBot();
  back(guildId, queued.ok ? "health" : "busy", "health");
}

/** Undo one settings change, as the dashboard's own Undo does: only if nothing changed since. */
export async function staffUndoSettingAction(form: FormData) {
  const { guildId, id } = ids(form);
  if (!guildId || !id) redirect("/staff");
  const { session, db } = await staffActor(`/staff/servers/${guildId}`);
  const result = await undoSettingsChange(db, guildId, id, {
    userId: session.userId,
    username: `${session.username} (Garrison staff)`.slice(0, 100),
  });
  await auditAction(
    session,
    "undo_setting",
    "guild",
    guildId,
    `change ${id}: ${result.ok ? "undone" : result.reason}`,
  );
  back(guildId, result.ok ? "undone" : `undo_${result.reason}`, "changes");
}

/** Send a failed dashboard request again, as its requester sent it. */
export async function staffRetryRequestAction(form: FormData) {
  const { guildId, id } = ids(form);
  if (!guildId || !id) redirect("/staff");
  const { session, db } = await staffActor(`/staff/servers/${guildId}`);
  const copy = await staffRetryAction(db, guildId, id);
  await auditAction(session, "retry_request", "guild", guildId, `request ${id} → ${copy ?? "no"}`);
  if (copy) wakeBot();
  back(guildId, copy ? "retried" : "not_retried", "requests");
}

/** Stop a dashboard request stuck waiting or running. */
export async function staffCancelRequestAction(form: FormData) {
  const { guildId, id } = ids(form);
  if (!guildId || !id) redirect("/staff");
  const { session, db } = await staffActor(`/staff/servers/${guildId}`);
  const cancelled = await staffCancelAction(db, session.userId, id);
  await auditAction(session, "cancel_request", "guild", guildId, `request ${id}`);
  back(guildId, cancelled ? "cancelled" : "not_cancelled", "requests");
}

/** Give the server AI supplies (1 to 1,000, 30 days), with why, for the audit. */
export async function staffGiveSuppliesAction(form: FormData) {
  const { guildId } = ids(form);
  if (!guildId) redirect("/staff");
  const { session, db } = await staffActor(`/staff/servers/${guildId}`);
  const amount = Number(form.get("amount"));
  const why = String(form.get("why") ?? "")
    .trim()
    .slice(0, 300);
  if (!Number.isInteger(amount) || amount < 1 || amount > 1000 || !why)
    back(guildId, "supplies_bad", "ai");
  const grant = await staffGrantSupplies(db, session.userId, guildId, amount);
  await auditAction(session, "give_supplies", "guild", guildId, `${amount} supplies: ${why}`);
  back(guildId, grant ? "supplies" : "supplies_bad", "ai");
}
