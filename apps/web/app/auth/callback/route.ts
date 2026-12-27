import { discordConnectionProviders } from "@garrison/brand";
import { createWebSession, syncLinksFromSource } from "@garrison/db";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { linksFromConnections } from "@/lib/barracks";
import { getDb } from "@/lib/db";
import {
  exchangeCode,
  fetchMe,
  fetchMyConnections,
  fetchMyGuilds,
  revokeToken,
} from "@/lib/discord";
import { env } from "@/lib/env";
import { canManage } from "@/lib/permissions";
import { hashToken, randomToken, safeEqual, safeNext } from "@/lib/security";
import {
  cookieOptions,
  getSession,
  OAUTH_COOKIE,
  SESSION_COOKIE,
  SESSION_TTL_MS,
} from "@/lib/session";

function fail(reason: string) {
  const response = NextResponse.redirect(new URL(`/login?error=${reason}`, env().APP_URL), 303);
  response.cookies.delete(OAUTH_COOKIE);
  return response;
}

/** Finish Discord login. The state must match, the token is used for two reads and then revoked. */
export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  let saved: { state?: unknown; verifier?: unknown; next?: unknown; purpose?: unknown } = {};
  try {
    saved = JSON.parse((await cookies()).get(OAUTH_COOKIE)?.value ?? "{}");
  } catch {
    return fail("state");
  }
  // Linking games starts on the Account page, so it ends there too, whatever happened.
  const games = (result: string) => {
    const response = NextResponse.redirect(
      new URL(`/account?tab=accounts&${result}`, env().APP_URL),
      303,
    );
    response.cookies.delete(OAUTH_COOKIE);
    return response;
  };
  const linking = saved.purpose === "connections";
  if (url.searchParams.get("error")) return linking ? games("error=canceled") : fail("denied");
  if (
    !code ||
    !state ||
    typeof saved.state !== "string" ||
    typeof saved.verifier !== "string" ||
    !safeEqual(state, saved.state)
  ) {
    return fail("state");
  }

  let token: string;
  try {
    token = (await exchangeCode(code, saved.verifier)).access_token;
  } catch {
    return linking ? games("error=discord") : fail("discord");
  }
  try {
    if (linking) {
      // Linking accounts: the Discord account that approved must be the one signed in.
      const [session, me] = await Promise.all([getSession(), fetchMe(token)]);
      if (!session || session.userId !== me.id) return fail("mismatch");
      const links = linksFromConnections(await fetchMyConnections(token)).map((l) => ({
        ...l,
        userId: me.id,
        source: "discord" as const,
      }));
      await syncLinksFromSource(await getDb(), me.id, "discord", discordConnectionProviders, links);
      return games(links.length ? "linked=discord" : "linked=discord-none");
    }

    const [me, guilds] = await Promise.all([fetchMe(token), fetchMyGuilds(token)]);
    // Every server the user can manage, with or without Garrison: the server list
    // offers to add Garrison to the rest. Display data only; access is checked live.
    const manageableGuilds = guilds
      .filter((g) => g.owner || canManage(BigInt(g.permissions)))
      .filter((g) => /^\d{17,20}$/.test(g.id))
      .slice(0, 200)
      .map((g) => ({
        id: g.id,
        name: String(g.name ?? "").slice(0, 100) || "Unnamed server",
        icon: typeof g.icon === "string" && /^(a_)?[0-9a-f]{32}$/.test(g.icon) ? g.icon : null,
      }));

    const sessionToken = randomToken();
    await createWebSession(await getDb(), {
      tokenHash: hashToken(sessionToken),
      userId: me.id,
      username: me.global_name || me.username,
      // The staff pages require two-factor authentication on the Discord account.
      mfa: me.mfa_enabled === true,
      manageableGuildIds: manageableGuilds.map((g) => g.id),
      manageableGuilds,
      // Every server they're in, for ones shared with them by role. Display only.
      memberGuildIds: guilds
        .map((g) => g.id)
        .filter((id) => /^\d{17,20}$/.test(id))
        .slice(0, 200),
      expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    const next = safeNext(typeof saved.next === "string" ? saved.next : null);
    const response = NextResponse.redirect(new URL(next, env().APP_URL), 303);
    response.cookies.set(SESSION_COOKIE, sessionToken, cookieOptions(SESSION_TTL_MS / 1000));
    response.cookies.delete(OAUTH_COOKIE);
    return response;
  } catch {
    return linking ? games("error=discord") : fail("discord");
  } finally {
    await revokeToken(token);
  }
}
