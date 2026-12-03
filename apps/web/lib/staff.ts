import "server-only";
import { inviteSettings } from "@garrison/brand";
import { isStaff, recordRelease, recordStaffAudit, type StaffTargetKind } from "@garrison/db";
import { notFound, redirect } from "next/navigation";
import { after } from "next/server";
import { getDb } from "./db";
import { getSession, requireSession } from "./session";

/** Where staff go when their sign-in didn't have Discord two-factor authentication on. */
export const STAFF_TWO_FACTOR_PATH = "/staff/two-factor";

/**
 * Garrison staff only (`platform_staff`, which only the database owner can write). Everyone
 * else gets the same 404 as a page that doesn't exist. Staff also need a sign-in made with
 * two-factor authentication on their Discord account: a stolen password alone never opens
 * these pages.
 */
export async function requireStaff(next: string) {
  const session = await requireSession(next);
  const db = await getDb();
  if (!(await isStaff(db, session.userId))) notFound();
  if (!session.mfa) redirect(STAFF_TWO_FACTOR_PATH);
  // The dashboard version now running, first seen when staff next open a page (S4).
  const release = process.env.GARRISON_RELEASE;
  if (release)
    after(async () => {
      await recordRelease(await getDb(), "web", release);
    });
  return { session, db };
}

/** Staff changes need a sign-in this recent, so an old forgotten session can't make them. */
export const STAFF_FRESH_MS = 12 * 3_600_000;

/** True when this session signed in long enough ago that staff changes need a fresh sign-in. */
export const staleForChanges = (session: { createdAt: Date }, now = Date.now()) =>
  now - session.createdAt.getTime() > STAFF_FRESH_MS;

/**
 * The same check for a staff Server Action (a public POST endpoint): a session, staff, a
 * sign-in with two-factor on, from the last 12 hours, or the 404 (or sign in again). The
 * database functions behind the writes check staff again.
 */
export async function staffActor(back: string) {
  const session = await getSession();
  if (!session) redirect(`/login?next=${encodeURIComponent(back)}`);
  const db = await getDb();
  if (!(await isStaff(db, session.userId))) notFound();
  if (!session.mfa) redirect(STAFF_TWO_FACTOR_PATH);
  if (staleForChanges(session)) redirect(`/login?next=${encodeURIComponent(back)}`);
  return { session, db };
}

/** Note a staff page view in the staff audit, after the response. */
export function auditView(
  session: { userId: string; username: string },
  targetKind: StaffTargetKind,
  targetId: string | null,
  detail?: string | null,
) {
  after(async () => {
    await recordStaffAudit(await getDb(), {
      staffId: session.userId,
      staffName: session.username,
      action: "view",
      targetKind,
      targetId,
      detail: detail ?? null,
    });
  });
}

/** Note a staff action in the staff audit (before it redirects). */
export async function auditAction(
  session: { userId: string; username: string },
  action: string,
  targetKind: StaffTargetKind,
  targetId: string | null,
  detail?: string | null,
) {
  await recordStaffAudit(await getDb(), {
    staffId: session.userId,
    staffName: session.username,
    action,
    targetKind,
    targetId,
    detail: detail ?? null,
  });
}

/** The staff pages' tabs, in order. */
export const STAFF_TABS = [
  { href: "/staff", label: "Overview" },
  { href: "/staff/errors", label: "Errors" },
  { href: "/staff/system", label: "System" },
  { href: "/staff/controls", label: "Controls" },
  { href: "/staff/replies", label: "Replies" },
  { href: "/staff/audit", label: "Audit" },
] as const;

/** Discord's names for the permissions Garrison asks for (packages/brand inviteSettings). */
const PERMISSION_NAMES: Record<number, string> = {
  1: "Kick Members",
  2: "Ban Members",
  4: "Manage Channels",
  5: "Manage Server",
  6: "Add Reactions",
  7: "View Audit Log",
  9: "Video",
  10: "View Channels",
  11: "Send Messages",
  13: "Manage Messages",
  14: "Embed Links",
  15: "Attach Files",
  16: "Read Message History",
  18: "Use External Emojis",
  20: "Connect",
  21: "Speak",
  24: "Move Members",
  25: "Use Voice Activity",
  26: "Change Nickname",
  28: "Manage Roles",
  29: "Manage Webhooks",
  35: "Create Public Threads",
  37: "Use External Stickers",
  38: "Send Messages in Threads",
  40: "Timeout Members",
};
const ADMINISTRATOR = 1n << 3n;

/** The permissions Garrison asks for that it doesn't have in a server, by name. */
export function missingPermissions(have: bigint): string[] {
  if (have & ADMINISTRATOR) return [];
  const missing: string[] = [];
  for (let bit = 0; bit < 64; bit++) {
    const flag = 1n << BigInt(bit);
    if (inviteSettings.permissions & flag && !(have & flag))
      missing.push(PERMISSION_NAMES[bit] ?? `Permission ${bit}`);
  }
  return missing;
}
