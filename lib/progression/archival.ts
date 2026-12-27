import { db } from "@/db/client";
import { member } from "@/db/schema";
import { revokeAllForMemberTx } from "@/lib/auth/session";
import {
  hasOtherActiveAdministrator,
  lockAccountRows,
  lockAdministratorSet,
} from "@/lib/authz/administrator-set";
import { resolvePrincipal } from "@/lib/authz/policy";
import { canManageAccounts } from "@/lib/authz/progression";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";

export { ADMINISTRATOR_SET_LOCK, lockAdministratorSet } from "@/lib/authz/administrator-set";

/**
 * Archives an account: revokes sessions in the same transaction and blocks future sign-in (the SIWE
 * verifier already rejects archived members). Memberships, history, lifecycle, profile and wallet
 * identities are untouched. Lifecycle is never changed or inferred.
 */
export async function archiveMember(actorId: string, memberId: string): Promise<void> {
  z.string().uuid().parse(memberId);
  z.string().uuid().parse(actorId);
  await db.transaction(async (tx) => {
    await lockAccountRows(tx, actorId, memberId);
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
    if (
      target.orgPermission === "administrator" &&
      !(await hasOtherActiveAdministrator(tx, memberId))
    )
      throw new ProgressionRuleError("Keep at least one active administrator.");
    await tx.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, memberId));
    const sessions = await revokeAllForMemberTx(tx, memberId);
    await recordWorkspaceActivity(tx, actorId, "member", memberId, "account.archived", {
      archived: { previous: "false", next: "true" },
      sessionsRevoked: { previous: null, next: String(sessions) },
    });
  });
}
