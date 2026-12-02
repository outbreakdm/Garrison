"use server";

import {
  getStaffServer,
  queueDashboardAction,
  SWITCH_AREA_KEYS,
  staffSetBlock,
  staffSetNotice,
  staffSetSwitch,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { wakeBot } from "@/lib/bot";
import { isSnowflake } from "@/lib/security";
import { auditAction, staffActor } from "@/lib/staff";

/**
 * Staff controls (docs/ROADMAP.md S5): kill switches, the banner, blocks and leaving a server.
 * Each checks the session and staff here; the database functions check staff again. The risky
 * ones need a word typed to confirm, so a stray click can't pause Garrison or block someone.
 */

const text = (form: FormData, name: string, max = 300) =>
  String(form.get(name) ?? "")
    .trim()
    .slice(0, max);

const done = (what: string, anchor: string) => redirect(`/staff/controls?done=${what}#${anchor}`);

/** Pause or resume an area, for every server or one. Pausing needs "pause" typed. */
export async function staffSwitchAction(form: FormData) {
  const { session, db } = await staffActor("/staff/controls");
  const area = text(form, "area", 40);
  const scope = text(form, "scope", 20);
  const guildId = scope === "all" || scope === "" ? "" : scope;
  const pause = form.get("op") === "pause";
  if (!SWITCH_AREA_KEYS.includes(area as never) || (guildId && !isSnowflake(guildId)))
    done("switch_bad", "switches");
  const reason = text(form, "reason");
  if (pause && (!reason || text(form, "confirm").toLowerCase() !== "pause"))
    done("switch_confirm", "switches");
  await staffSetSwitch(db, session.userId, area, guildId, pause, reason);
  await auditAction(
    session,
    pause ? "pause_area" : "resume_area",
    guildId ? "guild" : "page",
    guildId || "controls",
    `${area}${pause ? `: ${reason}` : ""}`,
  );
  done(pause ? "paused" : "resumed", "switches");
}

const HOURS = new Set(["1", "4", "24", "72"]);

/** Put up the banner (for some hours, or until taken down), or take it down. */
export async function staffNoticeAction(form: FormData) {
  const { session, db } = await staffActor("/staff/controls");
  const clear = form.get("op") === "clear";
  const message = clear ? "" : text(form, "message");
  if (!clear && !message) done("notice_bad", "notice");
  const hours = text(form, "hours", 3);
  const until = HOURS.has(hours) ? new Date(Date.now() + Number(hours) * 3_600_000) : null;
  const tone = form.get("tone") === "warn" ? "warn" : "info";
  await staffSetNotice(db, session.userId, message, tone, until);
  await auditAction(
    session,
    clear ? "clear_notice" : "set_notice",
    "page",
    "controls",
    clear ? null : message,
  );
  done(clear ? "notice_cleared" : "notice_set", "notice");
}

/** Block or unblock a server or a person. Blocking needs the ID typed again. */
export async function staffBlockAction(form: FormData) {
  const { session, db } = await staffActor("/staff/controls");
  const kind = form.get("kind") === "guild" ? "guild" : "user";
  const id = text(form, "id", 20);
  const block = form.get("op") === "block";
  if (!isSnowflake(id)) done("block_bad", "blocks");
  const reason = text(form, "reason");
  if (block && (!reason || text(form, "confirm", 20) !== id)) done("block_confirm", "blocks");
  try {
    await staffSetBlock(db, session.userId, kind, id, block, reason);
  } catch {
    // Staff can't be blocked; anything else invalid was caught above.
    done("block_staff", "blocks");
  }
  await auditAction(session, block ? "block" : "unblock", kind, id, block ? reason : null);
  done(block ? "blocked" : "unblocked", "blocks");
}

/** Have Garrison leave a server. Needs the server's name typed exactly. */
export async function staffLeaveAction(form: FormData) {
  const guildId = text(form, "guildId", 20);
  if (!isSnowflake(guildId)) redirect("/staff");
  const back = `/staff/servers/${guildId}`;
  const { session, db } = await staffActor(back);
  const server = await getStaffServer(db, guildId);
  if (!server || text(form, "confirm", 100) !== server.name)
    redirect(`${back}?done=leave_confirm#leave`);
  const queued = await queueDashboardAction(
    db,
    guildId,
    { id: session.userId, name: `${session.username} (Garrison staff)` },
    { kind: "staff_leave", payload: {} },
  );
  await auditAction(session, "leave_server", "guild", guildId, text(form, "reason") || null);
  if (queued.ok) wakeBot();
  redirect(`${back}?done=${queued.ok ? "leaving" : "busy"}#leave`);
}
