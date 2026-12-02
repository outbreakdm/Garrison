import { exportMyData, recordStaffAudit } from "@garrison/db";
import { NextResponse } from "next/server";
import { getDb } from "@/lib/db";
import { isSnowflake } from "@/lib/security";
import { requireStaff } from "@/lib/staff";

/**
 * Staff: the same file a person gets from Download your data, for when they ask support for
 * it (S6). Staff only; recorded in the staff audit; never cached.
 */
export async function GET(_request: Request, { params }: { params: Promise<{ userId: string }> }) {
  const { userId } = await params;
  if (!isSnowflake(userId)) return new NextResponse("Not found", { status: 404 });
  const { session } = await requireStaff(`/staff/users/${userId}`);
  const db = await getDb();
  const data = await exportMyData(db, userId);
  await recordStaffAudit(db, {
    staffId: session.userId,
    staffName: session.username,
    action: "export_user",
    targetKind: "user",
    targetId: userId,
  });
  const body = {
    about:
      "Everything Garrison keeps that is this person's own, exported by Garrison staff at their request. Records a server keeps about them (moderation cases, staff notes, tickets, its event log) belong to that server.",
    exportedAt: new Date().toISOString(),
    account: { discordId: userId },
    ...data,
  };
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(JSON.stringify(body, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="garrison-data-${userId}-${day}.json"`,
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
