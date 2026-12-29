import { type NextRequest, NextResponse } from "next/server";
import { isSnowflake } from "@/lib/security";
import { getSession } from "@/lib/session";

/**
 * Discord sends the owner here after Guild Install when the invite URL includes
 * this redirect. guild_id is only a hint: the Overview still checks they manage
 * the server. Signed-out owners sign in first, then land on that Overview.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const guildId = request.nextUrl.searchParams.get("guild_id") ?? "";
  const next = isSnowflake(guildId) ? `/servers/${guildId}` : "/servers";
  const session = await getSession().catch(() => null);
  const dest = session ? next : `/login?next=${encodeURIComponent(next)}`;
  return NextResponse.redirect(new URL(dest, request.url), 302);
}
