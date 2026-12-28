import { env } from "@/lib/env";

export class OriginMismatchError extends Error {
  constructor() {
    super("Request Origin does not match APP_ORIGIN");
    this.name = "OriginMismatchError";
  }
}

/**
 * Same-origin (CSRF) check for every mutation. The browser-set Origin must equal the configured
 * public origin. Host and X-Forwarded-* are never consulted: a proxy or client controls them.
 */
export function assertSameOriginHeaders(headers: Pick<Headers, "get">): void {
  if (headers.get("origin") !== env.APP_ORIGIN) throw new OriginMismatchError();
}

export function assertSameOrigin(request: Request): void {
  assertSameOriginHeaders(request.headers);
}

/** An absolute URL on the public origin. `request.url` names the server's own address instead. */
export function appUrl(path: `/${string}`): URL {
  return new URL(path, env.APP_ORIGIN);
}

/**
 * Where to go after signing in. The requested page comes from the address bar, so anyone can write
 * it. It is parsed exactly as a browser would, because `/\\host` and `/<tab>/host` both leave the
 * site, and the result is an absolute address on our own origin. Anything else becomes Home.
 */
export function signInDestination(requested: unknown): string {
  const home = appUrl("/").href;
  if (typeof requested !== "string" || !requested.startsWith("/")) return home;
  let url: URL;
  try {
    url = new URL(requested, env.APP_ORIGIN);
  } catch {
    return home;
  }
  // Signing in again, or an endpoint that answers with data, is not a place to land.
  if (url.origin !== env.APP_ORIGIN || /^\/(login|api)(\/|$)/.test(url.pathname)) return home;
  return url.href;
}

export function withOriginCheck(
  handler: (request: Request) => Response | Promise<Response>,
): (request: Request) => Promise<Response> {
  return async (request) => {
    try {
      assertSameOrigin(request);
    } catch (error) {
      if (error instanceof OriginMismatchError) {
        return Response.json({ code: "origin_mismatch" }, { status: 403 });
      }
      throw error;
    }
    return handler(request);
  };
}
