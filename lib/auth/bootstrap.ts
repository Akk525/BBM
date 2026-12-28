import { db } from "@/db/client";
import { accessRequest, activity, member, walletIdentity } from "@/db/schema";
import { createAccountFromRequest } from "@/lib/auth/access-request";
import { lockAdministratorSet } from "@/lib/authz/administrator-set";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { eq } from "drizzle-orm";
import { isAddress, zeroAddress } from "viem";

const BOOTSTRAP_VERB = "account.administrator_bootstrapped";

/** An expected refusal. Its message is safe to print: it names no other member or wallet. */
export class BootstrapError extends Error {}

/** Lowercase or uppercase is accepted; mixed case must carry a valid EIP-55 checksum. */
export function parseWalletAddress(value: string): string {
  const digits = value.slice(2);
  const oneCase = digits === digits.toLowerCase() || digits === digits.toUpperCase();
  if (!isAddress(value, { strict: !oneCase }))
    throw new BootstrapError("The wallet address is not valid. Copy it again from the wallet.");
  const address = value.toLowerCase();
  if (address === zeroAddress) throw new BootstrapError("The zero address cannot be used.");
  return address;
}

async function requireNoAdministrator(tx: PolicyTransaction) {
  const administrators = await tx
    .select({ archivedAt: member.archivedAt })
    .from(member)
    .where(eq(member.orgPermission, "administrator"));
  if (administrators.some((row) => row.archivedAt === null))
    throw new BootstrapError("An active administrator already exists. Use Admin > Access instead.");
  // Two independent records of an earlier administrator: the account, which the application archives
  // but never deletes, and the audit entry, which its database role cannot change (ADR 0007).
  const [used] = await tx
    .select({ id: activity.id })
    .from(activity)
    .where(eq(activity.verb, BOOTSTRAP_VERB))
    .limit(1);
  if (used || administrators.length > 0)
    throw new BootstrapError(
      "This workspace already had an administrator. Follow the administrator recovery procedure.",
    );
}

async function requireProvenRequest(tx: PolicyTransaction, address: string, lock: boolean) {
  const query = tx.select().from(accessRequest).where(eq(accessRequest.address, address));
  const [request] = await (lock ? query.for("update") : query);
  if (request?.status !== "pending")
    throw new BootstrapError(
      "This wallet has no pending access request. Its owner must sign in and request access first.",
    );
  const [linked] = await tx
    .select({ id: walletIdentity.id })
    .from(walletIdentity)
    .where(eq(walletIdentity.address, address));
  if (linked) throw new BootstrapError("This wallet already belongs to an account.");
  return request;
}

/** Checks everything and writes nothing, so the operator can compare the name and wallet first. */
export async function previewBootstrap(value: string) {
  const address = parseWalletAddress(value);
  return db.transaction(
    async (tx) => {
      await requireNoAdministrator(tx);
      const request = await requireProvenRequest(tx, address, false);
      return { address, displayName: request.displayName, requestedAt: request.createdAt };
    },
    { accessMode: "read only" },
  );
}

/**
 * Creates the workspace's first administrator, once (ADR 0007). Only a command with database access
 * can call this; no route does.
 *
 * The wallet must have a pending access request. Submitting one required signing in with that
 * wallet, so a mistyped address cannot become an administrator nobody can use.
 */
export async function bootstrapAdministrator(value: string, now = new Date()): Promise<string> {
  const address = parseWalletAddress(value);
  return db.transaction(async (tx) => {
    // Row lock first, then the exclusive lock, then authoritative reads (lib/progression/locks.ts).
    const request = await requireProvenRequest(tx, address, true);
    await lockAdministratorSet(tx);
    await requireNoAdministrator(tx);
    const memberId = await createAccountFromRequest(tx, request, "administrator", null, now);
    // No member acted, so the audit names none. The verb identifies the operator command.
    await recordWorkspaceActivity(tx, null, "member", memberId, BOOTSTRAP_VERB, {
      orgPermission: { previous: null, next: "administrator" },
    });
    return memberId;
  });
}
