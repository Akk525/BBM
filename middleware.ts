import { SESSION_COOKIE_NAME } from "@/lib/auth/constants";
import { parseAppOrigin } from "@/lib/http/app-origin";
import { type NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE_NAME)) return NextResponse.next();

  // request.url names the server's own address behind a proxy. This runs outside the Node runtime,
  // so it validates APP_ORIGIN itself instead of importing lib/env.
  const loginUrl = new URL("/login", parseAppOrigin(process.env.APP_ORIGIN ?? ""));
  loginUrl.searchParams.set("next", `${request.nextUrl.pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!api/auth|login|access-request|_next/static|_next/image|favicon.ico).*)"],
};
