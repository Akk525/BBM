import { db } from "@/db/client";
import { accessRequest, activity, member, person, walletIdentity } from "@/db/schema";
import { canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { eq } from "drizzle-orm";

export class AccessRequestError extends Error {
  constructor(
    public readonly code: "forbidden" | "not_found" | "not_pending" | "already_member",
    public readonly status: number,
  ) {
    super(code);
  }
}

export type AccessRequestFields = {
  displayName: string;
  contact: string;
  message: string;
};

export async function submitAccessRequest(
  address: string,
  fields: AccessRequestFields,
  now = new Date(),
): Promise<string> {
  return db.transaction(async (tx) => {
    const [identity] = await tx
      .select({ id: walletIdentity.id })
      .from(walletIdentity)
      .where(eq(walletIdentity.address, address));
    if (identity) throw new AccessRequestError("already_member", 409);

    const [request] = await tx
      .insert(accessRequest)
      .values({ address, ...fields, status: "pending", createdAt: now })
      .onConflictDoUpdate({
        target: accessRequest.address,
        set: {
          ...fields,
          status: "pending",
          decidedBy: null,
          decidedAt: null,
        },
      })
      .returning({ id: accessRequest.id });
    if (!request) throw new Error("Failed to save access request");

    await tx.insert(activity).values({
      actorAddress: address,
      subjectType: "access_request",
      subjectId: request.id,
      verb: "requested_access",
      occurredAt: now,
    });
    return request.id;
  });
}

/** Admin-only transaction hook for the future access-request approval UI. */
export async function approveAccessRequest(id: string, decidedBy: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const principal = await resolvePrincipal(decidedBy, tx);
    if (!principal || !canManageMembers(principal)) throw new AccessRequestError("forbidden", 403);
    const [request] = await tx
      .select()
      .from(accessRequest)
      .where(eq(accessRequest.id, id))
      .for("update");
    if (!request) throw new AccessRequestError("not_found", 404);
    if (request.status !== "pending") throw new AccessRequestError("not_pending", 409);

    const [existing] = await tx
      .select({ id: walletIdentity.id })
      .from(walletIdentity)
      .where(eq(walletIdentity.address, request.address));
    if (existing) throw new AccessRequestError("already_member", 409);

    const [created] = await tx
      .insert(person)
      .values({ kind: "member" })
      .returning({ id: person.id });
    if (!created) throw new Error("Failed to create person");
    await tx.insert(member).values({
      personId: created.id,
      displayName: request.displayName,
      orgPermission: "member",
    });
    await tx.insert(walletIdentity).values({ memberId: created.id, address: request.address });
    await tx
      .update(accessRequest)
      .set({ status: "approved", decidedBy, decidedAt: now })
      .where(eq(accessRequest.id, id));
    return created.id;
  });
}

/** Admin-only transaction hook; denied requests remain available for audit and resubmission. */
export async function denyAccessRequest(id: string, decidedBy: string, now = new Date()) {
  return db.transaction(async (tx) => {
    const principal = await resolvePrincipal(decidedBy, tx);
    if (!principal || !canManageMembers(principal)) throw new AccessRequestError("forbidden", 403);
    const [request] = await tx
      .select()
      .from(accessRequest)
      .where(eq(accessRequest.id, id))
      .for("update");
    if (!request) throw new AccessRequestError("not_found", 404);
    if (request.status !== "pending") throw new AccessRequestError("not_pending", 409);
    await tx
      .update(accessRequest)
      .set({ status: "denied", decidedBy, decidedAt: now })
      .where(eq(accessRequest.id, id));
  });
}
