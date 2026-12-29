import { installRedirectUri, inviteUrl } from "@garrison/brand";
import { cleanRef, recordReferral } from "@garrison/db";
import { type NextRequest, NextResponse } from "next/server";
import { getDb } from "@/lib/db";

/**
 * The landing page's Add to Discord buttons: counts the click under its ?ref= (or "direct"),
 * then forwards to Discord's invite. A failed count never stops the invite.
 */
export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const clientId = process.env.DISCORD_CLIENT_ID;
  if (!clientId || !/^\d+$/.test(clientId))
    return NextResponse.redirect(new URL("/", request.url), 302);
  const ref = cleanRef(request.nextUrl.searchParams.get("ref")) ?? "direct";
  try {
    const error = await recordReferral(await getDb(), ref, "add");
    if (error) console.warn("Counting an Add to Discord click failed", error);
  } catch (error) {
    console.warn("Counting an Add to Discord click failed", error);
  }
  return NextResponse.redirect(
    inviteUrl(
      clientId,
      undefined,
      installRedirectUri(process.env.APP_URL, process.env.DISCORD_INSTALL_REDIRECT),
    ),
    {
      status: 302,
      headers: { "cache-control": "no-store" },
    },
  );
}
