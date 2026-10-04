import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import { cookies } from "next/headers";
import type { CookieWriter } from "./session";

export const AUTH_STATE_COOKIE_NAME = "br_auth_state";
export const AUTH_STATE_TTL_MS = 15 * 60 * 1000;

type AuthState = { address: string; iat: number };

function signature(payload: string): string {
  return createHmac("sha256", env.AUTH_STATE_SECRET).update(payload).digest("base64url");
}

export function encodeAuthState(state: AuthState): string {
  const payload = Buffer.from(JSON.stringify(state)).toString("base64url");
  return `${payload}.${signature(payload)}`;
}

export function decodeAuthState(value: string, now = new Date()): AuthState | null {
  const [payload, suppliedSignature] = value.split(".");
  if (!payload || !suppliedSignature) return null;
  const expectedSignature = signature(payload);
  const supplied = Buffer.from(suppliedSignature);
  const expected = Buffer.from(expectedSignature);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) return null;

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString()) as AuthState;
    if (!/^0x[0-9a-f]{40}$/.test(parsed.address) || !Number.isSafeInteger(parsed.iat)) return null;
    if (parsed.iat > now.getTime() || now.getTime() - parsed.iat >= AUTH_STATE_TTL_MS) return null;
    return parsed;
  } catch {
    return null;
  }
}

export async function setAuthStateCookie(
  address: string,
  options: { cookieStore?: CookieWriter; now?: Date } = {},
): Promise<void> {
  const now = options.now ?? new Date();
  const store = options.cookieStore ?? (await cookies());
  store.set(AUTH_STATE_COOKIE_NAME, encodeAuthState({ address, iat: now.getTime() }), {
    httpOnly: true,
    secure: true,
    sameSite: "lax",
    path: "/",
    expires: new Date(now.getTime() + AUTH_STATE_TTL_MS),
  });
}
