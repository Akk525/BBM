import { db } from "@/db/client";
import { SESSION_ABSOLUTE_TTL_MS } from "@/lib/auth/constants";
import { type SQL, sql } from "drizzle-orm";

const HOUR_MS = 60 * 60 * 1000;
/** Kept a day for investigating sign-in problems (ADR 0002). Nonces hold a client address. */
export const NONCE_GRACE_MS = 24 * HOUR_MS;
export const RATE_LIMIT_GRACE_MS = HOUR_MS;
export const SWEEP_BATCH_SIZE = 500;
export const SWEEP_MAX_BATCHES = 40;

export type SweepResult = { deleted: number; complete: boolean };

/**
 * Deletes one kind of expired row in small transactions. Rows locked elsewhere are skipped and left
 * for the next run, so overlapping runs and live sign-ins never wait for each other.
 */
async function sweep(
  table: SQL,
  key: SQL,
  expired: SQL,
  batchSize: number,
  maxBatches: number,
): Promise<SweepResult> {
  let deleted = 0;
  for (let batch = 0; batch < maxBatches; batch += 1) {
    const count = await db.transaction(async (tx) => {
      await tx.execute(sql`set local statement_timeout = '10s'`);
      const result = await tx.execute(sql`
        delete from ${table} where (${key}) in (
          select ${key} from ${table} where ${expired}
          order by expires_at limit ${batchSize} for update skip locked
        )`);
      return result.rowCount ?? 0;
    });
    deleted += count;
    if (count < batchSize) return { deleted, complete: true };
  }
  return { deleted, complete: false };
}

/**
 * Removes only expired sign-in records: sessions, nonces and rate-limit windows (ADR 0007). Every
 * reader already rejects these rows, so this is housekeeping, never a security boundary. Access
 * requests, activity and all organizational records are out of scope whatever their age.
 */
export async function sweepExpiredAuth(
  options: { now?: Date; batchSize?: number; maxBatches?: number } = {},
) {
  const now = options.now ?? new Date();
  const size = options.batchSize ?? SWEEP_BATCH_SIZE;
  const batches = options.maxBatches ?? SWEEP_MAX_BATCHES;
  const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
  return {
    sessions: await sweep(
      sql`session`,
      sql`id`,
      // The same two limits resolveSession applies.
      sql`(expires_at <= ${before(0)}::timestamptz
        or created_at <= ${before(SESSION_ABSOLUTE_TTL_MS)}::timestamptz)`,
      size,
      batches,
    ),
    nonces: await sweep(
      sql`auth_nonce`,
      sql`nonce`,
      sql`expires_at <= ${before(NONCE_GRACE_MS)}::timestamptz`,
      size,
      batches,
    ),
    rateLimits: await sweep(
      sql`rate_limit_window`,
      sql`route, subject`,
      sql`expires_at <= ${before(RATE_LIMIT_GRACE_MS)}::timestamptz`,
      size,
      batches,
    ),
  };
}
