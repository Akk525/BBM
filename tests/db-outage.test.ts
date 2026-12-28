import { createDatabasePool } from "@/db/pool";
import { createReadinessProbe, probeDatabase } from "@/lib/health";
import { sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Client } from "pg";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { databaseLink } from "./helpers/db-link";

/**
 * The independent review's failure: with the database silent, readiness checks used up every pooled
 * connection, and sign-in stayed down after the database returned.
 */
const LIMITS = { acquireMs: 400, statementMs: 300, silentMs: 500 };
const nap = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const within = <T>(work: Promise<T>, ms = 3_000) =>
  Promise.race([
    work.then(
      () => "done",
      () => "failed",
    ),
    nap(ms).then(() => "stuck"),
  ]);

let link: Awaited<ReturnType<typeof databaseLink>>;
let pool: ReturnType<typeof createDatabasePool>;
let database: ReturnType<typeof drizzle>;
const read = () => database.execute(sql`select 1`);
const write = () => database.transaction((tx) => tx.execute(sql`select 1`));

beforeEach(async () => {
  link = await databaseLink(process.env.DATABASE_URL ?? "");
  pool = createDatabasePool(link.url, LIMITS);
  database = drizzle(pool);
});
afterEach(async () => {
  await link.close();
  await Promise.race([pool.end(), nap(500)]);
});

describe("application database access during an outage", () => {
  it("recovers on the same pool after every connection was lost to a silent database", async () => {
    // Open connections first, so that work fails on established connections and on new ones.
    await Promise.all(Array.from({ length: 6 }, read));
    link.set("silent");
    const during = await Promise.all(
      Array.from({ length: 24 }, (_, index) => within(index % 2 ? read() : write())),
    );
    expect(new Set(during)).toEqual(new Set(["failed"]));
    link.set("pass");
    await nap(1_200);
    expect(await Promise.all(Array.from({ length: 12 }, () => within(read())))).not.toContain(
      "stuck",
    );
    expect(await Promise.all([within(read()), within(write())])).toEqual(["done", "done"]);
    expect(pool.waitingCount).toBe(0);
  }, 20_000);

  it("gives the slot back when a connection dies before its transaction starts", async () => {
    for (let round = 0; round < 12; round += 1) {
      link.set("pass");
      await read().catch(() => {});
      link.set("silent");
      expect(await within(write())).toBe("failed");
    }
    link.set("pass");
    await nap(1_200);
    expect(await Promise.all([within(read()), within(write())])).toEqual(["done", "done"]);
    expect(pool.totalCount).toBeLessThanOrEqual(2);
  }, 30_000);

  it("fails only the transaction when its connection is cut, never the process", async () => {
    const uncaught: unknown[] = [];
    const record = (error: unknown) => uncaught.push(error);
    const existing = process.listeners("uncaughtException");
    process.removeAllListeners("uncaughtException");
    process.on("uncaughtException", record);
    try {
      const work = database.transaction(async (tx) => {
        await tx.execute(sql`select 1`);
        link.cut();
        await nap(100);
        await tx.execute(sql`select 1`);
      });
      expect(await within(work)).toBe("failed");
      await nap(50);
    } finally {
      process.removeAllListeners("uncaughtException");
      for (const listener of existing) process.on("uncaughtException", listener);
    }
    expect(uncaught).toEqual([]);
    expect(await within(write())).toBe("done");
  });

  it("cancels a statement on the server when it runs too long", async () => {
    await expect(database.execute(sql`select pg_sleep(5)`)).rejects.toMatchObject({
      code: "57014",
    });
    expect(await within(read())).toBe("done");
  });
});

describe("readiness during an outage", () => {
  const probe = (reuseMs = 0, timeoutMs = 200) =>
    createReadinessProbe((signal) => probeDatabase(link.url, signal), timeoutMs, reuseMs);

  it("uses one connection at a time, leaves none behind and recovers by itself", async () => {
    const isReady = probe();
    expect(await isReady()).toBe(true);
    link.set("silent");
    link.resetPeak();
    for (let round = 0; round < 12; round += 1) {
      const answers = await Promise.all(Array.from({ length: 10 }, () => isReady()));
      expect(new Set(answers)).toEqual(new Set([false]));
      await nap(20);
      expect(link.stats().open).toBe(0);
    }
    expect(link.stats().peak).toBe(1);
    link.set("refuse");
    expect(await isReady()).toBe(false);
    link.set("pass");
    expect(await isReady()).toBe(true);
    await nap(50);
    expect(link.stats().open).toBe(0);
  }, 20_000);

  it("has PostgreSQL cancel a blocked check before answering", async () => {
    // A plain connection: the pool would end this transaction, and with it the lock, too soon.
    const holder = new Client({ connectionString: process.env.DATABASE_URL });
    await holder.connect();
    const isReady = createReadinessProbe((signal) => probeDatabase(link.url, signal), 2_000, 0);
    try {
      await holder.query("begin");
      await holder.query("lock table member in access exclusive mode");
      const answer = isReady();
      await nap(300);
      const waiting = async () =>
        (
          await holder.query(
            "select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'",
          )
        ).rows[0]?.n;
      expect(await waiting()).toBe(1);
      expect(await answer).toBe(false);
      expect(await waiting()).toBe(0);
    } finally {
      await holder.end();
    }
    expect(await isReady()).toBe(true);
  }, 10_000);

  it("does not take a connection from the application", async () => {
    await probe()();
    expect(pool.totalCount).toBe(0);
  });
});
