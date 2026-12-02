import "server-only";
import { isStaff } from "@garrison/db";
import { notFound } from "next/navigation";
import { getDb } from "./db";
import { requireSession } from "./session";

/**
 * Garrison staff only (`platform_staff`). Everyone else gets the same 404 as a page that
 * doesn't exist, so the staff pages don't show up to anyone probing for them.
 */
export async function requireStaff(next: string) {
  const session = await requireSession(next);
  const db = await getDb();
  if (!(await isStaff(db, session.userId))) notFound();
  return { session, db };
}

/** The staff pages' tabs, in order. */
export const STAFF_TABS = [
  { href: "/staff", label: "Overview" },
  { href: "/staff/errors", label: "Errors" },
] as const;
