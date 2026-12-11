import { sql } from "drizzle-orm";
import type { PolicyTransaction } from "./policy";

/**
 * The administrator-set advisory lock. Protocol (lib/progression/locks.ts):
 *
 *   - Revocations (account archival, any future promotion or demotion of `org_permission`) take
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
