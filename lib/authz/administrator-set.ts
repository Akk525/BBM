import { member } from "@/db/schema";
import { and, eq, isNull, ne, sql } from "drizzle-orm";
import type { PolicyTransaction } from "./policy";

/**
 * The administrator-set advisory lock. Protocol (lib/progression/locks.ts):
 *
 *   - Revocations (account archival, every change of `org_permission`) take
 *     their member-row locks first, then the EXCLUSIVE form, then read and write.
 *   - Authority-dependent writes take the SHARED form after their last row-touching statement,
 *     re-resolve the actor and commit without touching further rows.
 *
 * A transaction holding this lock never waits for a row lock. Transaction-scoped: released at
 * commit or rollback.
 */

/** Fixed 64-bit key for the organization's administrator set ("BUM admins"). */
export const ADMINISTRATOR_SET_LOCK = 0x42554d41444d494en;

/** Exclusive form: take every member-row lock the transaction needs BEFORE this call. */
export async function lockAdministratorSet(tx: PolicyTransaction): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(${ADMINISTRATOR_SET_LOCK.toString()}::bigint)`);
}

/** Shared form: take it after the mutation and audit; touch no rows afterwards. */
export async function shareAdministratorSet(tx: PolicyTransaction): Promise<void> {
  await tx.execute(
    sql`select pg_advisory_xact_lock_shared(${ADMINISTRATOR_SET_LOCK.toString()}::bigint)`,
  );
}

/**
 * Member rows an account change touches, in ID order, before the exclusive lock: the target FOR NO
 * KEY UPDATE (the write) and the actor FOR KEY SHARE (the audit's foreign key), so nothing waits
 * for a row while holding the advisory lock.
 */
export async function lockAccountRows(tx: PolicyTransaction, actorId: string, memberId: string) {
  for (const id of [...new Set([actorId, memberId])].sort())
    await tx
      .select({ id: member.personId })
      .from(member)
      .where(eq(member.personId, id))
      .for(id === memberId ? "no key update" : "key share");
}

/** Call only while holding the exclusive lock. */
export async function hasOtherActiveAdministrator(tx: PolicyTransaction, memberId: string) {
  const [other] = await tx
    .select({ id: member.personId })
    .from(member)
    .where(
      and(
        eq(member.orgPermission, "administrator"),
        isNull(member.archivedAt),
        ne(member.personId, memberId),
      ),
    )
    .limit(1);
  return Boolean(other);
}
