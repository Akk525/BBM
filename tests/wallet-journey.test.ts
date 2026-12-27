import { adminAction } from "@/app/admin/actions";
import AccessRequestsPage from "@/app/admin/requests/page";
import { POST as logout } from "@/app/api/auth/logout/route";
import { db } from "@/db/client";
import { accessRequest, activity, authNonce, member, session } from "@/db/schema";
import { listPendingAccessRequests } from "@/lib/auth/access-request";
import { createAccessRequestHandler } from "@/lib/auth/access-request-submit";
import { SESSION_COOKIE_NAME, SESSION_IDLE_TTL_MS, resolveSession } from "@/lib/auth/session";
import { createVerifyHandler } from "@/lib/auth/verify";
import { getRequestPrincipal } from "@/lib/authz/policy";
import { archiveMember } from "@/lib/progression/archival";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { verifyMessage } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { createSiweMessage } from "viem/siwe";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

/** One browser's cookie jar, shared by every handler. */
const jar = vi.hoisted(() => new Map<string, string>());
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { value: jar.get(name) } : undefined),
    set: (name: string, value: string) => jar.set(name, value),
    delete: (name: string) => jar.delete(name),
  }),
  headers: async () => new Headers({ host: "bum.example.com", origin: "https://bum.example.com" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
}));

const ORIGIN = "https://bum.example.com";
const headers = { host: "bum.example.com", origin: ORIGIN };
// Generated for this run only; never a real wallet.
const wallet = privateKeyToAccount(generatePrivateKey());

let ip = 0;
async function signIn(signer = wallet) {
  const now = new Date();
  const nonce = `journey${++ip}nonce${now.getTime()}`;
  const expirationTime = new Date(now.getTime() + 600_000);
  await db
    .insert(authNonce)
    .values({ nonce, createdAt: now, expiresAt: expirationTime, issuedToIp: "203.0.113.1" });
  const message = createSiweMessage({
    address: wallet.address,
    chainId: 1,
    domain: "bum.example.com",
    uri: ORIGIN,
    version: "1",
    nonce,
    issuedAt: now,
    expirationTime,
  });
  // Real ECDSA verification, without the network client used for smart-contract wallets.
  const verify = createVerifyHandler({
    verifySignature: (parameters) => verifyMessage(parameters),
  });
  return verify(
    new Request(`${ORIGIN}/api/auth/verify`, {
      method: "POST",
      headers: {
        ...headers,
        "content-type": "application/json",
        "x-forwarded-for": `203.0.113.${ip}`,
      },
      body: JSON.stringify({ message, signature: await signer.signMessage({ message }) }),
    }),
  );
}

async function requestAccess() {
  const body = new FormData();
  body.set("displayName", "Journey Applicant");
  body.set("contact", "journey-contact");
  body.set("message", "journey-message");
  return createAccessRequestHandler()(
    new Request(`${ORIGIN}/api/auth/access-request`, {
      method: "POST",
      headers: { ...headers, "x-forwarded-for": `203.0.113.${ip}` },
      body,
    }),
  );
}

/** Runs `work` as another browser signed in to `sessionId`. */
async function as<T>(sessionId: string, work: () => Promise<T>) {
  const saved = new Map(jar);
  jar.clear();
  jar.set(SESSION_COOKIE_NAME, sessionId);
  try {
    return await work();
  } finally {
    jar.clear();
    for (const [key, value] of saved) jar.set(key, value);
  }
}

const command = (fields: Record<string, string>) => {
  const form = new FormData();
  for (const [key, value] of Object.entries(fields)) form.set(key, value);
  return adminAction({}, form);
};

describe("wallet journey with a real signature", () => {
  let admin: string;
  const adminSession = "e".repeat(64);
  beforeEach(async () => {
    await resetDb();
    jar.clear();
    admin = await addPerson("Journey Admin", "administrator");
    const { walletIdentity } = await import("@/db/schema");
    const [identity] = await db
      .insert(walletIdentity)
      .values({ memberId: admin, address: `0x${"e".repeat(40)}` })
      .returning();
    const now = new Date();
    await db.insert(session).values({
      id: adminSession,
      memberId: admin,
      walletIdentityId: identity?.id ?? "",
      createdAt: now,
      lastSeenAt: now,
      expiresAt: new Date(now.getTime() + SESSION_IDLE_TTL_MS),
    });
  });

  it("covers request, approval, session, permission, logout, archival and rejected return", async () => {
    // A signature from another key never authenticates this address.
    expect((await signIn(privateKeyToAccount(generatePrivateKey()))).status).toBe(401);

    const unknown = await signIn();
    expect([unknown.status, await unknown.json()]).toEqual([200, { status: "no_member" }]);
    expect(await getRequestPrincipal()).toBeNull();
    expect((await requestAccess()).status).toBe(303);
    const [request] = await db.select().from(accessRequest);
    const requestId = request?.id ?? "";

    // The applicant cannot approve themselves.
    expect(await command({ operation: "approve_request", requestId })).toHaveProperty("error");
    await as(adminSession, async () => {
      const html = renderToStaticMarkup(await AccessRequestsPage());
      expect(html).toContain("Journey Applicant");
      expect(html).toContain("journey-contact");
      expect(await command({ operation: "approve_request", requestId })).toEqual({ success: true });
      expect(await command({ operation: "approve_request", requestId })).toEqual({
        error: "This request has already been decided. Refresh the page.",
      });
    });

    expect((await signIn()).status).toBe(204);
    const principal = await getRequestPrincipal();
    expect(principal?.orgPermission).toBe("member");
    const memberId = principal?.memberId ?? "";
    await expect(AccessRequestsPage()).rejects.toThrow("NOT_FOUND");
    await expect(listPendingAccessRequests(memberId)).rejects.toThrow("forbidden");

    // The session survives reuse, and an idle one expires.
    const id = jar.get(SESSION_COOKIE_NAME) ?? "";
    expect(await resolveSession(id, new Date(Date.now() + 86_400_000 * 2))).not.toBeNull();
    expect(await resolveSession(id, new Date(Date.now() + 86_400_000 * 40))).toBeNull();

    const permission = (expected: string, next: string) =>
      as(adminSession, () =>
        command({
          operation: "set_permission",
          memberId,
          expected,
          permission: next,
          confirm: "on",
        }),
      );
    expect(await permission("member", "administrator")).toEqual({ success: true });
    expect((await getRequestPrincipal())?.orgPermission).toBe("administrator");
    expect(renderToStaticMarkup(await AccessRequestsPage())).toContain("No pending requests");
    expect(await permission("administrator", "member")).toEqual({ success: true });
    await expect(AccessRequestsPage()).rejects.toThrow("NOT_FOUND");

    const stale = jar.get(SESSION_COOKIE_NAME) ?? "";
    expect(
      (await logout(new Request(`${ORIGIN}/api/auth/logout`, { method: "POST", headers }))).status,
    ).toBe(204);
    expect(await getRequestPrincipal()).toBeNull();
    expect(await resolveSession(stale)).toBeNull();

    expect((await signIn()).status).toBe(204);
    expect(await getRequestPrincipal()).not.toBeNull();
    await archiveMember(admin, memberId);
    expect(await getRequestPrincipal()).toBeNull();
    const refused = await signIn();
    expect([refused.status, await refused.json()]).toEqual([403, { code: "access_removed" }]);
    expect(await db.select().from(session).where(eq(session.memberId, memberId))).toEqual([]);
  });

  it("denies a request without creating a member and audits decisions without applicant details", async () => {
    await signIn();
    await requestAccess();
    const [request] = await db.select().from(accessRequest);
    const requestId = request?.id ?? "";
    await as(adminSession, async () => {
      expect(await command({ operation: "deny_request", requestId })).toEqual({ success: true });
    });
    expect(await db.select().from(member)).toHaveLength(1);
    // A denied applicant may ask again; approval then works.
    expect((await requestAccess()).status).toBe(303);
    await as(adminSession, () => command({ operation: "approve_request", requestId }));
    const decisions = (await db.select().from(activity)).filter((row) =>
      row.verb.startsWith("account.request_"),
    );
    expect(decisions.map((row) => row.verb).sort()).toEqual([
      "account.request_approved",
      "account.request_denied",
    ]);
    const text = JSON.stringify(decisions).toLowerCase();
    for (const secret of ["journey", wallet.address.toLowerCase()])
      expect(text).not.toContain(secret);
  });
});
