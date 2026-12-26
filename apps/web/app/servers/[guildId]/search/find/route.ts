import { searchServer } from "@/lib/search";
import { checkGuildAccess } from "@/lib/session";

/** The Ctrl K palette's results as you type; the search page shows the same ones. */
export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ guildId: string }> }) {
  const { guildId } = await params;
  const ok = await checkGuildAccess(guildId, "viewer", "any");
  if (!ok) return new Response("Not found", { status: 404 });
  const groups = await searchServer({
    guildId: ok.guild.id,
    access: ok.access,
    q: new URL(req.url).searchParams.get("q"),
    limit: 5,
  });
  return Response.json({ groups }, { headers: { "cache-control": "private, no-store" } });
}
