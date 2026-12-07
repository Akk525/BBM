import { db } from "@/db/client";
import { member } from "@/db/schema";
import { revokeAllForMemberTx } from "@/lib/auth/session";
import { type PolicyTransaction, resolvePrincipal } from "@/lib/authz/policy";
import { canManageAccounts } from "@/lib/authz/progression";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";

/** Fixed 64-bit key for the organization's administrator set ("BUM admins"). */
export const ADMINISTRATOR_SET_LOCK = 0x42554d41444d494en;

/**
 * Serializes every change that can remove an active administrator: account archival now, and any
 * future promotion or demotion of `member.org_permission`, which MUST call this helper too.
 *
 * It MUST be the first lock taken in its transaction (before any project or member row lock), so it
 * never waits while holding a row lock. Transaction-scoped: released at commit or rollback.
 */
export async function lockAdministratorSet(tx: PolicyTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${ADMINISTRATOR_SET_LOCK.toString()}::bigint)`);
}

/**
 * Archives an account: revokes sessions in the same transaction and blocks future sign-in (the SIWE
 * verifier already rejects archived members). Memberships, history, lifecycle, profile and wallet
 * identities are untouched. Lifecycle is never changed or inferred.
 */
export async function archiveMember(actorId: string, memberId: string): Promise<void> {
  z.string().uuid().parse(memberId);
  await db.transaction(async (tx) => {
    await lockAdministratorSet(tx);
    const actor = await resolvePrincipal(actorId, tx);
    if (!actor || !canManageAccounts(actor)) throw new WorkspaceAccessError();
    const [target] = await tx
      .select({
        id: member.personId,
        orgPermission: member.orgPermission,
        archivedAt: member.archivedAt,
      })
      .from(member)
      .where(eq(member.personId, memberId))
      .for("update");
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
