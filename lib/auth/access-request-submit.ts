import { AccessRequestError, submitAccessRequest } from "@/lib/auth/access-request";
import { AUTH_STATE_COOKIE_NAME, decodeAuthState } from "@/lib/auth/state-cookie";
import { getClientIp } from "@/lib/http/client-ip";
import { withOriginCheck } from "@/lib/http/origin";
import { check } from "@/lib/ratelimit";
import { cookies } from "next/headers";
import { z } from "zod";

const requestFields = z.object({
  displayName: z.string().trim().min(1).max(120),
  contact: z.string().trim().min(1).max(255),
  message: z.string().trim().max(2000),
});

export function createAccessRequestHandler(
  options: { now?: () => Date; getAuthState?: () => Promise<string | null> } = {},
) {
  return withOriginCheck(async (request) => {
    const now = options.now?.() ?? new Date();
    const cookieValue = options.getAuthState
      ? await options.getAuthState()
      : ((await cookies()).get(AUTH_STATE_COOKIE_NAME)?.value ?? null);
    const state = cookieValue ? decodeAuthState(cookieValue, now) : null;
    if (!state) return Response.json({ code: "invalid_auth_state" }, { status: 401 });

    const route = "auth:access-request";
    if (
      !(await check(route, getClientIp(request.headers), { now })).allowed ||
      !(await check(route, state.address, { now })).allowed
    ) {
      return Response.json({ code: "rate_limited" }, { status: 429 });
    }

    let body: unknown;
    try {
      const form = await request.formData();
      body = Object.fromEntries(form.entries());
    } catch {
      return Response.json({ code: "invalid_request" }, { status: 400 });
    }
    const parsed = requestFields.safeParse(body);
    if (!parsed.success) return Response.json({ code: "invalid_request" }, { status: 400 });

    try {
      await submitAccessRequest(state.address, parsed.data, now);
    } catch (error) {
      if (error instanceof AccessRequestError) {
        return Response.json({ code: error.code }, { status: error.status });
      }
      throw error;
    }
    return Response.redirect(new URL("/access-request?submitted=1", request.url), 303);
  });
}
