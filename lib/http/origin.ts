export class OriginMismatchError extends Error {
  constructor() {
    super("Request Origin does not match Host");
    this.name = "OriginMismatchError";
  }
}

export function assertSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const host = request.headers.get("host");

  if (!origin || !host) throw new OriginMismatchError();

  let originHost: string;
  try {
    originHost = new URL(origin).host;
  } catch {
    throw new OriginMismatchError();
  }

  if (originHost !== host) throw new OriginMismatchError();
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
