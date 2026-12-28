import type { Socket } from "node:net";
import { env } from "@/lib/env";
import { Client } from "pg";

const PROBE_TIMEOUT_MS = 2_000;
/** Shorter than the probe, so PostgreSQL cancels a blocked check before we answer. */
const PROBE_STATEMENT_MS = 1_500;
/** How long an aborted probe may take to stop before callers are answered anyway. */
const STOP_MS = 250;
/** Anyone can call the endpoint, so an answer is reused for this long. */
const REUSE_MS = 5_000;

/**
 * Proves the connection, the migrated schema and this role's read grant, without reading a row.
 *
 * It opens its own connection, so it can never use up the application's. When `signal` aborts it
 * destroys that connection, and it settles only once nothing is left open.
 */
export async function probeDatabase(url: string, signal: AbortSignal): Promise<void> {
  const client = new Client({ connectionString: url, statement_timeout: PROBE_STATEMENT_MS });
  // Read at the time of use: TLS replaces the first socket.
  const destroy = () =>
    (client as unknown as { connection: { stream: Socket } }).connection.stream.destroy();
  client.on("error", () => {});
  signal.addEventListener("abort", destroy, { once: true });
  try {
    signal.throwIfAborted();
    await client.connect();
    await client.query("select person_id from member limit 0");
    await client.end();
  } finally {
    signal.removeEventListener("abort", destroy);
    destroy();
  }
}

/**
 * At most one probe runs at a time, however long it takes. An aborted probe should stop at once; if
 * it doesn't, callers are still answered and no other probe starts.
 */
export function createReadinessProbe(
  probe: (signal: AbortSignal) => Promise<unknown> = (signal) =>
    probeDatabase(env.DATABASE_URL, signal),
  timeoutMs = PROBE_TIMEOUT_MS,
  reuseMs = REUSE_MS,
) {
  let latest: { at: number; running: boolean; ready: Promise<boolean> } | null = null;
  return function isReady(now = Date.now()): Promise<boolean> {
    if (latest && (latest.running || now - latest.at < reuseMs)) return latest.ready;
    const abort = new AbortController();
    let giveUp: ReturnType<typeof setTimeout>;
    const deadline = new Promise<boolean>((resolve) => {
      giveUp = setTimeout(() => resolve(false), timeoutMs + STOP_MS);
    });
    const timer = setTimeout(() => abort.abort(), timeoutMs);
    const result = probe(abort.signal)
      .then(
        () => true,
        () => false,
      )
      .finally(() => {
        clearTimeout(timer);
        clearTimeout(giveUp);
        current.running = false;
      });
    const current = { at: now, running: true, ready: Promise.race([result, deadline]) };
    latest = current;
    return current.ready;
  };
}

export const isDatabaseReady = createReadinessProbe();
