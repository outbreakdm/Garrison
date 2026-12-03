import { type NextRequest, NextResponse } from "next/server";
import { hostRedirect, hostsFor } from "./lib/hosts";

/**
 * Routes the public site and dashboard hosts (lib/hosts.ts), then sets
 * security headers. Authorization lives in each page and route
 * (requireSession / requireGuildAccess), never here: a proxy-only auth check
 * is one bypass away from no auth at all.
 */
export function proxy(request: NextRequest) {
  // garrisonbot.com is the public site; dash.garrisonbot.com is the dashboard.
  const moved = hostRedirect(
    request.headers.get("host"),
    request.nextUrl.pathname,
    request.nextUrl.search,
    process.env.APP_URL,
  );
  if (moved) return NextResponse.redirect(moved, 308);

  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const isDev = process.env.NODE_ENV === "development";
  // The public site's "Build me a…" box posts to the dashboard host (APP_URL).
  const hosts = hostsFor(process.env.APP_URL);
  const dashboardOrigin = hosts?.site ? ` https://${hosts.dashboard}` : "";
  const csp = [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    `style-src 'self' 'nonce-${nonce}'`,
    // React streams some parts of a page in a hidden holder before moving them into place;
    // inside an SVG (the Insights charts) that holder is <svg style="display:none">. This
    // allows exactly that one attribute value, by hash, and no other inline style.
    "style-src-attr 'unsafe-hashes' 'sha256-aqNNdDLnnrDOnTNdkJpYlAxKVJtLt9CtFLklmInuUAE='",
    "img-src 'self' data: https://cdn.discordapp.com",
    "font-src 'self'",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    // Upgrading and managing a plan hand off to Stripe's hosted pages. Battle.net's
    // authorize page redirects to its sign-in page on other battle.net and blizzard.com
    // hosts, and browsers check every step of a form's redirects against this list.
    `form-action 'self'${dashboardOrigin} https://discord.com https://*.battle.net https://*.blizzard.com https://checkout.stripe.com https://billing.stripe.com`,
    // The website verify page's captcha (Cloudflare Turnstile) runs in a frame.
    ...(request.nextUrl.pathname.startsWith("/verify/")
      ? ["frame-src https://challenges.cloudflare.com"]
      : []),
    // A shared Insights page may sit in another site's frame (Notion, a wiki) when its
    // manager allows it: the page itself refuses frames otherwise (Sec-Fetch-Dest).
    request.nextUrl.pathname.startsWith("/share/insights/")
      ? "frame-ancestors https:"
      : "frame-ancestors 'none'",
    ...(isDev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");

  const requestHeaders = new Headers(request.headers);
  requestHeaders.set("x-nonce", nonce);
  requestHeaders.set("Content-Security-Policy", csp);
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set("Content-Security-Policy", csp);
  // The staff pages (/staff): never stored by a browser or proxy, never indexed, and never
  // named in the Referer when following a link out (to Stripe, say).
  if (request.nextUrl.pathname === "/staff" || request.nextUrl.pathname.startsWith("/staff/")) {
    response.headers.set("Cache-Control", "no-store, max-age=0");
    response.headers.set("X-Robots-Tag", "noindex, nofollow");
    response.headers.set("Referrer-Policy", "no-referrer");
  }
  return response;
}

export const config = {
  matcher: [
    {
      source: "/((?!_next/static|_next/image|favicon.ico).*)",
      missing: [
        { type: "header", key: "next-router-prefetch" },
        { type: "header", key: "purpose", value: "prefetch" },
      ],
    },
  ],
};
