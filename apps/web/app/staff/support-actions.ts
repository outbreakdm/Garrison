"use server";

import {
  addStaffNote,
  deleteStaffReply,
  eraseMyData,
  getStaffServer,
  saveStaffReply,
  staffEraseGuild,
} from "@garrison/db";
import { redirect } from "next/navigation";
import { isSnowflake } from "@/lib/security";
import { auditAction, staffActor } from "@/lib/staff";

/**
 * Staff support workflow (docs/ROADMAP.md S6): notes, saved replies, erasing a person's or a
 * server's data. Each checks the session, staff and a recent sign-in here (staffActor).
 */

const text = (form: FormData, name: string, max = 1000) =>
  String(form.get(name) ?? "")
    .trim()
    .slice(0, max);

const pageFor = (kind: "guild" | "user", id: string) =>
  kind === "guild" ? `/staff/servers/${id}` : `/staff/users/${id}`;

/** Add a note about a server or a person. */
export async function staffAddNoteAction(form: FormData) {
  const kind = form.get("kind") === "guild" ? "guild" : "user";
  const id = text(form, "id", 20);
  if (!isSnowflake(id)) redirect("/staff");
  const back = pageFor(kind, id);
  const { session, db } = await staffActor(back);
  const body = text(form, "body");
  if (body) {
    await addStaffNote(db, {
      targetKind: kind,
      targetId: id,
      body,
      staffId: session.userId,
      staffName: session.username,
    });
    await auditAction(session, "add_note", kind, id);
  }
  redirect(`${back}?done=${body ? "noted" : "note_empty"}#notes`);
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** Add, change or delete a saved reply. */
export async function staffReplyAction(form: FormData) {
  const { session, db } = await staffActor("/staff/replies");
  const id = text(form, "id", 36);
  if (form.get("op") === "delete") {
    if (UUID.test(id)) await deleteStaffReply(db, id);
    await auditAction(session, "delete_reply", "page", "replies", id);
    redirect("/staff/replies?done=deleted");
  }
  const title = text(form, "title", 100);
  const body = text(form, "body", 2000);
  const helpUrl = text(form, "helpUrl", 300);
  if (!title || !body || (helpUrl && !/^(https:\/\/[^\s]+|\/(?![/\\])[^\s]*)$/.test(helpUrl)))
    redirect("/staff/replies?done=bad");
  await saveStaffReply(db, {
    id: UUID.test(id) ? id : undefined,
    title,
    body,
    helpUrl: helpUrl || null,
    updatedBy: session.username,
  });
  await auditAction(session, UUID.test(id) ? "edit_reply" : "add_reply", "page", "replies", title);
  redirect("/staff/replies?done=saved");
}

/** Erase a person's own data (as their Erase your data does). Needs their ID typed again. */
export async function staffEraseUserAction(form: FormData) {
  const id = text(form, "id", 20);
  if (!isSnowflake(id)) redirect("/staff");
  const back = `/staff/users/${id}`;
  const { session, db } = await staffActor(back);
  if (text(form, "confirm", 20) !== id) redirect(`${back}?done=erase_confirm#erase`);
  await eraseMyData(db, id);
  await auditAction(session, "erase_user", "user", id, text(form, "reason", 300) || null);
  redirect(`${back}?done=erased#erase`);
}

/** Erase a server's data (Garrison must have left). Needs its name typed exactly. */
export async function staffEraseGuildAction(form: FormData) {
  const id = text(form, "guildId", 20);
  if (!isSnowflake(id)) redirect("/staff");
  const back = `/staff/servers/${id}`;
  const { session, db } = await staffActor(back);
  const server = await getStaffServer(db, id);
  if (!server || text(form, "confirm", 100) !== server.name)
    redirect(`${back}?done=erase_confirm#erase`);
  let result = "erased";
  try {
    await staffEraseGuild(db, session.userId, id);
  } catch (error) {
    const message = error instanceof Error ? `${error.message} ${String(error.cause ?? "")}` : "";
    result = /Stripe/.test(message)
      ? "erase_paid"
      : /still in/.test(message)
        ? "erase_present"
        : "erase_failed";
  }
  await auditAction(
    session,
    "erase_server",
    "guild",
    id,
    `${result}: ${text(form, "reason", 300)}`,
  );
  redirect(`${back}?done=${result}#erase`);
}
