import { db } from "@/db/client";
import { member, orgPermission } from "@/db/schema";
import {
  hasOtherActiveAdministrator,
  lockAccountRows,
  lockAdministratorSet,
} from "@/lib/authz/administrator-set";
import { resolvePrincipal } from "@/lib/authz/policy";
import { canManageAccounts } from "@/lib/authz/progression";
import { ProgressionRuleError } from "@/lib/progression/errors";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { z } from "zod";

const permissionInput = z.object({
  memberId: z.string().uuid(),
  permission: z.enum(orgPermission.enumValues),
  /** The permission the administrator saw when deciding. */
  expected: z.enum(orgPermission.enumValues),
  confirm: z.literal("on"),
});

/**
 * Changes a member's effective organization permission (ADR 0005). Positions, lifecycle,
 * memberships, assignments, wallets and sessions are untouched: every request resolves the live
 * permission, so the change applies to existing sessions from their next request.
 */
export async function setOrgPermission(actorId: string, input: unknown): Promise<void> {
  z.string().uuid().parse(actorId);
  const data = permissionInput.parse(input);
  await db.transaction(async (tx) => {
    await lockAccountRows(tx, actorId, data.memberId);
    await lockAdministratorSet(tx);
    // Authoritative: read after the exclusive lock (protocol in lib/progression/locks.ts).
    const actor = await resolvePrincipal(actorId, tx);
    if (!actor || !canManageAccounts(actor)) throw new WorkspaceAccessError();
    const [target] = await tx
      .select({ permission: member.orgPermission, archivedAt: member.archivedAt })
      .from(member)
      .where(eq(member.personId, data.memberId));
    if (!target) throw new WorkspaceAccessError();
    if (target.archivedAt)
      throw new ProgressionRuleError("Archived accounts cannot change permission.");
    if (target.permission !== data.expected)
      throw new ProgressionRuleError(
        "This member's permission has changed. Refresh the page and review it again.",
      );
    if (target.permission === data.permission) return;
    if (
      target.permission === "administrator" &&
      !(await hasOtherActiveAdministrator(tx, data.memberId))
    )
      throw new ProgressionRuleError("Keep at least one active administrator.");
    await tx
      .update(member)
      .set({ orgPermission: data.permission })
      .where(eq(member.personId, data.memberId));
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      data.memberId,
      "account.permission_changed",
      { orgPermission: { previous: target.permission, next: data.permission } },
    );
  });
}
