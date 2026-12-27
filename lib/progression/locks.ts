import { db } from "@/db/client";
import { member, position, project, team } from "@/db/schema";
import { shareAdministratorSet } from "@/lib/authz/administrator-set";
import { type PolicyTransaction, type Principal, resolvePrincipal } from "@/lib/authz/policy";
import { canManageProgression } from "@/lib/authz/progression";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { and, eq, isNull } from "drizzle-orm";
import { ProgressionRuleError } from "./errors";

/**
 * Lock protocol for Slice 05 writes (spec section 5, amended by the corrective implementation):
 *
 *   projects by ID → position → members by ID → history rows → mutation and audit
 *     → administrator-set lock (shared) → authoritative actor check → COMMIT
 *
 * Authority is confirmed at commit time. Every authority-dependent write takes the SHARED form of
 * the administrator-set advisory lock after its last row-touching statement, re-resolves the
 * actor, and touches no further rows. Every revocation (account archival and organization permission changes)
 * takes its member-row locks first and the EXCLUSIVE form last. Hence:
 *
 *   - a revocation that commits first is seen by the writer's final check (READ COMMITTED: the
 *     check is a new statement after the lock is granted), and the write rolls back with its audit;
 *   - a writer that passes its final check holds the shared lock until commit, so no revocation
 *     can commit between the check and the commit (including the audit write);
 *   - a transaction holding the advisory lock in either mode never waits for a row lock, so the
 *     advisory lock cannot take part in a deadlock.
 *
 * Member rows are locked FOR NO KEY UPDATE, which serializes writers per member without
 * conflicting with the KEY SHARE locks taken by foreign keys to `member`.
 */

export {
  ADMINISTRATOR_SET_LOCK,
  lockAdministratorSet,
  shareAdministratorSet,
} from "@/lib/authz/administrator-set";

/** A plain read of the actor's current authority: a screen, never proof for the commit. */
export async function requireManager(tx: PolicyTransaction, actorId: string): Promise<Principal> {
  const principal = await resolvePrincipal(actorId, tx);
  if (!principal || !canManageProgression(principal)) throw new WorkspaceAccessError();
  return principal;
}

/**
 * Commit-time authority. Call after the mutation and its audit, as the transaction's last
 * statements: nothing may touch rows afterwards.
 */
export async function confirmManager(tx: PolicyTransaction, actorId: string): Promise<void> {
  await shareAdministratorSet(tx);
  await requireManager(tx, actorId);
}

/**
 * The single transaction shape for every progression command: an early screen, the command's own
 * locks, mutation and audit, then commit-time authority. Early returns (no-ops) are confirmed too,
 * so a revoked actor never receives success.
 */
export function managerTransaction<T>(
  actorId: string,
  work: (tx: PolicyTransaction) => Promise<T>,
): Promise<T> {
  return db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    const result = await work(tx);
    await confirmManager(tx, actorId);
    return result;
  });
}

export async function lockProject(tx: PolicyTransaction, projectId: string) {
  const [row] = await tx
    .select({ id: project.id })
    .from(project)
    .where(eq(project.id, projectId))
    .for("update");
  if (!row) throw new WorkspaceAccessError();
}

export async function lockPosition(tx: PolicyTransaction, positionId: string) {
  const [row] = await tx.select().from(position).where(eq(position.id, positionId)).for("update");
  if (!row) throw new WorkspaceAccessError();
  return row;
}

/** Locks a member row (archived members included: history about them may still be recorded). */
export async function lockMember(tx: PolicyTransaction, memberId: string) {
  const [row] = await tx
    .select({ id: member.personId, archivedAt: member.archivedAt })
    .from(member)
    .where(eq(member.personId, memberId))
    .for("no key update");
  if (!row) throw new WorkspaceAccessError();
  return row;
}

export async function requireTeam(tx: PolicyTransaction, teamId: string) {
  const [row] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
  if (!row) throw new WorkspaceAccessError();
}

export async function requireActivePosition(tx: PolicyTransaction, positionId: string) {
  const [row] = await tx
    .select()
    .from(position)
    .where(and(eq(position.id, positionId), isNull(position.archivedAt)));
  if (!row) throw new ProgressionRuleError("Archived positions cannot receive new appointments.");
  return row;
}

/** Maps database integrity violations from concurrent writers to a user-safe rule error. */
export async function withIntegrity<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write();
  } catch (error) {
    const code =
      (error as { code?: string; cause?: { code?: string } }).code ??
      (error as { cause?: { code?: string } }).cause?.code;
    if (code === "23P01")
      throw new ProgressionRuleError(
        "This overlaps an existing record for the same member and scope.",
      );
    if (code === "23505")
      throw new ProgressionRuleError("A current record already exists for this member and scope.");
    if (code === "23514") throw new ProgressionRuleError("These dates contradict each other.");
    throw error;
  }
}
