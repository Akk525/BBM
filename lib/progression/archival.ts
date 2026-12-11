import { db } from "@/db/client";
import { member } from "@/db/schema";
import { revokeAllForMemberTx } from "@/lib/auth/session";
import { lockAdministratorSet } from "@/lib/authz/administrator-set";
import { type PolicyTransaction, resolvePrincipal } from "@/lib/authz/policy";
import { canManageAccounts } from "@/lib/authz/progression";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";

export { ADMINISTRATOR_SET_LOCK, lockAdministratorSet } from "@/lib/authz/administrator-set";

/**
 * Member rows an archival touches, in ID order, before the exclusive administrator-set lock (see
 * the protocol in locks.ts): the target FOR NO KEY UPDATE (the archival write) and the actor FOR
 * KEY SHARE (the audit's foreign key), so nothing waits for a row while holding the advisory lock.
 */
async function lockArchivalRows(tx: PolicyTransaction, actorId: string, memberId: string) {
  for (const id of [...new Set([actorId, memberId])].sort())
    await tx
      .select({ id: member.personId })
      .from(member)
      .where(eq(member.personId, id))
      .for(id === memberId ? "no key update" : "key share");
}

/**
 * Archives an account: revokes sessions in the same transaction and blocks future sign-in (the SIWE
 * verifier already rejects archived members). Memberships, history, lifecycle, profile and wallet
 * identities are untouched. Lifecycle is never changed or inferred.
 */
export async function archiveMember(actorId: string, memberId: string): Promise<void> {
  z.string().uuid().parse(memberId);
  z.string().uuid().parse(actorId);
  await db.transaction(async (tx) => {
    await lockArchivalRows(tx, actorId, memberId);
    await lockAdministratorSet(tx);
    // Authoritative: read after the exclusive lock, so every earlier revocation is visible and no
    // authority-dependent write can commit until this transaction ends.
    const actor = await resolvePrincipal(actorId, tx);
    if (!actor || !canManageAccounts(actor)) throw new WorkspaceAccessError();
    const [target] = await tx
      .select({
        id: member.personId,
        orgPermission: member.orgPermission,
        archivedAt: member.archivedAt,
      })
      .from(member)
      .where(eq(member.personId, memberId));
    if (!target) throw new WorkspaceAccessError();
    if (target.archivedAt) throw new ProgressionRuleError("This account is already archived.");
    if (target.orgPermission === "administrator") {
      const [others] = await tx
        .select({ count: sql<number>`count(*)::int` })
        .from(member)
        .where(
          and(
            eq(member.orgPermission, "administrator"),
            isNull(member.archivedAt),
            ne(member.personId, memberId),
          ),
        );
      if (!others?.count) throw new ProgressionRuleError("Keep at least one active administrator.");
    }
    await tx.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, memberId));
    const sessions = await revokeAllForMemberTx(tx, memberId);
    await recordWorkspaceActivity(tx, actorId, "member", memberId, "account.archived", {
      archived: { previous: "false", next: "true" },
      sessionsRevoked: { previous: null, next: String(sessions) },
    });
  });
}
