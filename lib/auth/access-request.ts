import { db } from "@/db/client";
import { accessRequest, activity, member, person, walletIdentity } from "@/db/schema";
import { shareAdministratorSet } from "@/lib/authz/administrator-set";
import { type PolicyTransaction, canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { asc, eq } from "drizzle-orm";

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

    // Checked after the write, which waits for any decision in progress on this request. Checking
    // first would miss an approval that commits during the wait, and put it back to pending.
    const [identity] = await tx
      .select({ id: walletIdentity.id })
      .from(walletIdentity)
      .where(eq(walletIdentity.address, address));
    if (identity) throw new AccessRequestError("already_member", 409);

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

async function requireRequestManager(actorId: string, database?: PolicyTransaction) {
  const principal = await resolvePrincipal(actorId, database);
  if (!principal || !canManageMembers(principal)) throw new AccessRequestError("forbidden", 403);
}

/** Commit-time authority (lib/progression/locks.ts): after the last row-touching statement. */
async function confirmRequestManager(tx: PolicyTransaction, actorId: string) {
  await shareAdministratorSet(tx);
  await requireRequestManager(actorId, tx);
}

/** Pending requests with applicant details, for administrators only. */
export async function listPendingAccessRequests(actorId: string) {
  await requireRequestManager(actorId);
  return db
    .select({
      id: accessRequest.id,
      address: accessRequest.address,
      displayName: accessRequest.displayName,
      contact: accessRequest.contact,
      message: accessRequest.message,
      createdAt: accessRequest.createdAt,
    })
    .from(accessRequest)
    .where(eq(accessRequest.status, "pending"))
    .orderBy(asc(accessRequest.createdAt), asc(accessRequest.id));
}

/** The one way a proven wallet becomes an account. Marks the request approved. */
export async function createAccountFromRequest(
  tx: PolicyTransaction,
  request: Pick<typeof accessRequest.$inferSelect, "id" | "address" | "displayName">,
  permission: typeof member.$inferSelect.orgPermission,
  decidedBy: string | null,
  now: Date,
): Promise<string> {
  const [existing] = await tx
    .select({ id: walletIdentity.id })
    .from(walletIdentity)
    .where(eq(walletIdentity.address, request.address));
  if (existing) throw new AccessRequestError("already_member", 409);

  const [created] = await tx.insert(person).values({ kind: "member" }).returning({ id: person.id });
  if (!created) throw new Error("Failed to create person");
  await tx.insert(member).values({
    personId: created.id,
    displayName: request.displayName,
    orgPermission: permission,
  });
  await tx.insert(walletIdentity).values({ memberId: created.id, address: request.address });
  await tx
    .update(accessRequest)
    .set({ status: "approved", decidedBy, decidedAt: now })
    .where(eq(accessRequest.id, request.id));
  return created.id;
}

/** Admin-only: creates the member with the `member` permission and links the proven wallet. */
export async function approveAccessRequest(id: string, decidedBy: string, now = new Date()) {
  return db.transaction(async (tx) => {
    await requireRequestManager(decidedBy, tx);
    const [request] = await tx
      .select()
      .from(accessRequest)
      .where(eq(accessRequest.id, id))
      .for("update");
    if (!request) throw new AccessRequestError("not_found", 404);
    if (request.status !== "pending") throw new AccessRequestError("not_pending", 409);

    const createdId = await createAccountFromRequest(tx, request, "member", decidedBy, now);
    // The account verb prefix keeps this in the administrative audit class.
    await recordWorkspaceActivity(tx, decidedBy, "access_request", id, "account.request_approved", {
      status: { previous: "pending", next: "approved" },
      memberId: { previous: null, next: createdId },
    });
    await confirmRequestManager(tx, decidedBy);
    return createdId;
  });
}

/** Admin-only transaction hook; denied requests remain available for audit and resubmission. */
export async function denyAccessRequest(id: string, decidedBy: string, now = new Date()) {
  return db.transaction(async (tx) => {
    await requireRequestManager(decidedBy, tx);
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
    await recordWorkspaceActivity(tx, decidedBy, "access_request", id, "account.request_denied", {
      status: { previous: "pending", next: "denied" },
    });
    await confirmRequestManager(tx, decidedBy);
  });
}
