import { db } from "@/db/client";
import { sql } from "drizzle-orm";

const PROBE_TIMEOUT_MS = 2_000;
/** Anyone can call the endpoint, so its answer is reused and at most one probe runs at a time. */
const REUSE_MS = 5_000;

/** Proves the connection, the migrated schema and this role's read grant, without reading a row. */
async function query() {
  await db.execute(sql`select person_id from member limit 0`);
}

export function createReadinessProbe(
  probe: () => Promise<unknown> = query,
  timeoutMs = PROBE_TIMEOUT_MS,
  reuseMs = REUSE_MS,
) {
  let latest: { at: number; ready: Promise<boolean> } | null = null;
  return function isReady(now = Date.now()): Promise<boolean> {
    if (latest && now - latest.at < reuseMs) return latest.ready;
    let timer: ReturnType<typeof setTimeout>;
    const ready = Promise.race([
      probe().then(
        () => true,
        () => false,
      ),
      new Promise<boolean>((resolve) => {
        timer = setTimeout(() => resolve(false), timeoutMs);
      }),
    ]).finally(() => clearTimeout(timer));
    latest = { at: now, ready };
    return ready;
  };
}

export const isDatabaseReady = createReadinessProbe();
