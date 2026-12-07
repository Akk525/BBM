import { member, position, project, team } from "@/db/schema";
import { type PolicyTransaction, type Principal, resolvePrincipal } from "@/lib/authz/policy";
import { canManageProgression } from "@/lib/authz/progression";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { and, eq, isNull } from "drizzle-orm";
import { ProgressionRuleError } from "./errors";

/**
 * Lock helpers for the Slice 05 order (spec section 5):
 *   administrator advisory lock → projects by ID → position → members by ID → history rows.
 */

/** Unlocked screen before any row lock (Cycle 01 F1 pattern), then re-resolved after locks. */
export async function requireManager(tx: PolicyTransaction, actorId: string): Promise<Principal> {
  const principal = await resolvePrincipal(actorId, tx);
  if (!principal || !canManageProgression(principal)) throw new WorkspaceAccessError();
  return principal;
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
    .for("update");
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
