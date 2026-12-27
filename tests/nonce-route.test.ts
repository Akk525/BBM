import { GET } from "@/app/api/auth/nonce/route";
import { db } from "@/db/client";
import { authNonce } from "@/db/schema";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

describe("GET /api/auth/nonce", () => {
  beforeEach(async () => {
    await resetDb();
  });

  it("stores a ten-minute nonce bound to the request IP", async () => {
    const before = Date.now();
    const response = await GET(
      new Request("http://localhost/api/auth/nonce", {
        headers: { "x-real-ip": "203.0.113.9", "x-forwarded-for": "198.51.100.1, 10.0.0.1" },
      }),
    );
    const body = (await response.json()) as { nonce: string };
    const [stored] = await db.select().from(authNonce).where(eq(authNonce.nonce, body.nonce));

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(body.nonce).toMatch(/^[a-zA-Z0-9]{8,}$/);
    expect(stored?.issuedToIp).toBe("203.0.113.9");
    expect(stored?.consumedAt).toBeNull();
    expect(stored?.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 10 * 60 * 1000);
    expect(stored?.expiresAt.getTime()).toBeLessThanOrEqual(Date.now() + 10 * 60 * 1000);
  });
});
