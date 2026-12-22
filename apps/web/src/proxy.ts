import { getSessionCookie } from "better-auth/cookies";
import { type NextRequest, NextResponse } from "next/server";

/**
 * Next.js Proxy, invoked only for `/studio/*`: optimistically redirects
 * visitors without a Better Auth session cookie to /login. This is only a fast
 * presence check: the authoritative session + admin-role validation runs
 * server-side in the Studio layout ({@link ./app/studio/layout}). Reading the
 * cookie directly (rather than fetching `/api/auth/get-session`) avoids a
 * cross-origin self fetch, which fails under local HTTPS dev proxies.
 *
 * Every other request skips the Proxy, so prerendered pages are served from
 * the CDN without a function invocation (Active CPU). PostHog needs no Proxy:
 * the `/ingest` rewrites live in `next.config.ts`, and the client SDK sets its
 * own identity cookie.
 *
 * @see {@link https://www.better-auth.com/docs/integrations/next Better Auth Next.js}
 */
export const proxy = (request: NextRequest) => {
  if (!getSessionCookie(request)) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  return NextResponse.next();
};

export const config = {
  matcher: "/studio/:path*",
};
