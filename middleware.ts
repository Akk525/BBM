import { SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { parseAppOrigin } from "@/lib/http/app-origin";
import { contentSecurityPolicy, strictTransportSecurity } from "@/lib/http/security-headers";
import { type NextRequest, NextResponse } from "next/server";

/** Reachable without a session cookie. Everything else redirects to sign-in. */
const PUBLIC_PATH =
  /^\/(api\/auth|login|access-request|api\/health$|api\/ready$|blocks\/[a-z-]+\.svg$)/;

export function middleware(request: NextRequest) {
  // request.url names the server's own address behind a proxy. This runs outside the Node runtime,
  // so it validates APP_ORIGIN itself instead of importing lib/env.
  const origin = parseAppOrigin(process.env.APP_ORIGIN ?? "");
  const nonce = btoa(crypto.randomUUID());
  const policy = contentSecurityPolicy(nonce, origin, process.env.NODE_ENV === "development");

  // Next.js rewrites 127.0.0.1 to localhost in middleware redirects, which is another origin. There,
  // each page's own server-side guard redirects instead, as it already does for an expired session.
  const pagesRedirect = origin.hostname === "127.0.0.1";

  let response: NextResponse;
  if (
    pagesRedirect ||
    request.cookies.has(SESSION_COOKIE_NAME) ||
    PUBLIC_PATH.test(request.nextUrl.pathname)
  ) {
    // Next.js reads the nonce from the request's policy and adds it to its own scripts.
    const headers = new Headers(request.headers);
    headers.set("Content-Security-Policy", policy);
    response = NextResponse.next({ request: { headers } });
  } else {
    const loginUrl = new URL("/login", origin);
    loginUrl.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    response = NextResponse.redirect(loginUrl);
  }
  response.headers.set("Content-Security-Policy", policy);
  const transport = strictTransportSecurity(origin);
  if (transport) response.headers.set("Strict-Transport-Security", transport);
  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
