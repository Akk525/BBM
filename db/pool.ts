import type { Socket } from "node:net";
import { Pool, type PoolClient } from "pg";

/** Every wait has an end, so a silent database cannot hold the application's connections. */
export const DATABASE_LIMITS = {
  /** Opening a connection, or waiting for a free one. */
  acquireMs: 5_000,
  /** One statement, or one idle transaction. PostgreSQL enforces both, so its locks end too. */
  statementMs: 10_000,
  /**
   * A connection that carries no traffic. Longer than a statement may take, so it ends only
   * connections whose other side is gone. No reset arrives for those.
   */
  silentMs: 15_000,
};

/** How long a holder gets to return a dead connection before the pool takes its slot back. */
const RECLAIM_MS = 500;

export function createDatabasePool(url: string, limits = DATABASE_LIMITS): Pool {
  const pool = new Pool({
    connectionString: url,
    connectionTimeoutMillis: limits.acquireMs,
    statement_timeout: limits.statementMs,
    idle_in_transaction_session_timeout: limits.statementMs,
  });
  const held = new Set<PoolClient>();
  pool.on("acquire", (client) => held.add(client));
  pool.on("release", (_error, client) => held.delete(client));

  pool.on("connect", (client) => {
    // Whoever holds the connection gets the failure from its own query. Without this listener, a
    // connection lost inside a transaction would also end the process.
    client.on("error", () => {});
    const { stream } = (client as unknown as { connection: { stream: Socket } }).connection;
    stream.setTimeout(limits.silentMs, () => stream.destroy());
    // Drizzle never releases a connection whose BEGIN fails. Each one would cost a slot for good.
    client.once("end", () => {
      setTimeout(() => {
        if (!held.has(client)) return;
        client.release(true);
        client.release = () => {};
      }, RECLAIM_MS).unref();
    });
  });

  // An idle connection was lost. The pool discards it and opens another when needed. The error can
  // name the host, so only its code is logged.
  pool.on("error", (error: Error & { code?: string }) => {
    console.error(`Database connection lost (${error.code ?? "unknown"}).`);
  });
  return pool;
}
