import { execFile } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { db } from "@/db/client";
import { accessRequest, activity, member, person, walletIdentity } from "@/db/schema";
import {
  approveAccessRequest,
  denyAccessRequest,
  submitAccessRequest,
} from "@/lib/auth/access-request";
import { bootstrapAdministrator, parseWalletAddress, previewBootstrap } from "@/lib/auth/bootstrap";
import { sweepExpiredAuth } from "@/lib/auth/sweep";
import { lockAdministratorSet } from "@/lib/authz/administrator-set";
import { setOrgPermission } from "@/lib/authz/org-permission";
import { archiveMember } from "@/lib/progression/archival";
import { progressionAuditClass } from "@/lib/progression/audit";
import { eq, sql } from "drizzle-orm";
import { privateKeyToAddress } from "viem/accounts";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const FIRST = `0x${"a1".repeat(20)}`;
const SECOND = `0x${"b2".repeat(20)}`;
const apply = (address: string, displayName = "First Admin") =>
  submitAccessRequest(address, { displayName, contact: "synthetic-contact", message: "" });
const administrators = () =>
  db.select().from(member).where(eq(member.orgPermission, "administrator"));

beforeEach(async () => {
  await resetDb();
});

describe("wallet address input", () => {
  it("accepts one case or a valid checksum", () => {
    const checksummed = privateKeyToAddress(`0x${"11".repeat(32)}`);
    expect(parseWalletAddress(checksummed)).toBe(checksummed.toLowerCase());
    expect(parseWalletAddress(FIRST)).toBe(FIRST);
    const swapped = checksummed.replace(/[a-f]/, (letter) => letter.toUpperCase());
    expect(() => parseWalletAddress(swapped)).toThrow("not valid");
  });

  it.each(["", "0x", "name.eth", FIRST.slice(2), `${FIRST}00`, `0x${"00".repeat(20)}`])(
    "rejects %j",
    (value) => expect(() => parseWalletAddress(value)).toThrow(),
  );
});

describe("first administrator bootstrap", () => {
  it("creates one account, wallet and audit record from a proven request", async () => {
    const requestId = await apply(FIRST);
    expect(await previewBootstrap(FIRST)).toMatchObject({ displayName: "First Admin" });
    expect(await administrators()).toEqual([]);

    const memberId = await bootstrapAdministrator(FIRST);
    expect(await administrators()).toMatchObject([{ personId: memberId, archivedAt: null }]);
    expect(await db.select().from(walletIdentity)).toMatchObject([{ memberId, address: FIRST }]);
    expect(await db.select().from(accessRequest)).toMatchObject([
      { id: requestId, status: "approved", decidedBy: null },
    ]);
    const audit = (await db.select().from(activity)).filter((row) =>
      row.verb.startsWith("account."),
    );
    expect(audit).toMatchObject([
      {
        actorId: null,
        actorAddress: null,
        subjectType: "member",
        subjectId: memberId,
        verb: "account.administrator_bootstrapped",
        payload: { changes: { orgPermission: { previous: null, next: "administrator" } } },
      },
    ]);
    expect(JSON.stringify(audit)).not.toMatch(/First Admin|synthetic-contact|0xa1/);
    expect(progressionAuditClass("member", audit[0]?.verb ?? "")).toBe("administrative");
  });

  it("refuses a wallet that has not signed in and requested access", async () => {
    await expect(bootstrapAdministrator(FIRST)).rejects.toThrow("no pending access request");
    await apply(FIRST);
    await db.update(accessRequest).set({ status: "denied" });
    await expect(bootstrapAdministrator(FIRST)).rejects.toThrow("no pending access request");
    expect(await db.select().from(person)).toEqual([]);
  });

  it("refuses while an active administrator exists", async () => {
    await addPerson("Existing", "administrator");
    await apply(FIRST);
    await expect(previewBootstrap(FIRST)).rejects.toThrow("already exists");
    await expect(bootstrapAdministrator(FIRST)).rejects.toThrow("already exists");
    expect(await administrators()).toHaveLength(1);
    expect((await db.select().from(accessRequest))[0]?.status).toBe("pending");
  });

  it("cannot be reused later as a recovery shortcut", async () => {
    await apply(FIRST);
    await bootstrapAdministrator(FIRST);
    await db.update(member).set({ archivedAt: new Date() });
    await apply(SECOND, "Second");
    await expect(bootstrapAdministrator(SECOND)).rejects.toThrow("already had an administrator");
  });

  it("stays used even if its audit record is gone", async () => {
    await apply(FIRST);
    await bootstrapAdministrator(FIRST);
    await db.update(member).set({ archivedAt: new Date() });
    await db.delete(activity);
    await apply(SECOND, "Second");
    await expect(previewBootstrap(SECOND)).rejects.toThrow("already had an administrator");
    await expect(bootstrapAdministrator(SECOND)).rejects.toThrow("already had an administrator");
    expect(await administrators()).toHaveLength(1);
  });

  it("works, with all account administration, when the audit is append-only", async () => {
    // What the deployment plan gives the runtime role. A table's owner can withhold these from
    // itself, so no second role is needed here.
    await db.execute(sql`revoke update, delete on table activity from current_user`);
    try {
      await apply(FIRST);
      const admin = await bootstrapAdministrator(FIRST);
      await apply(SECOND, "Second");
      const [pending] = await db
        .select()
        .from(accessRequest)
        .where(eq(accessRequest.address, SECOND));
      await denyAccessRequest(pending?.id ?? "", admin);
      await apply(SECOND, "Second again");
      const second = await approveAccessRequest(pending?.id ?? "", admin);
      await setOrgPermission(admin, {
        memberId: second,
        permission: "administrator",
        expected: "member",
        confirm: "on",
      });
      await archiveMember(admin, second);
      await sweepExpiredAuth();
      const count = (await db.select().from(activity)).length;
      expect(count).toBeGreaterThanOrEqual(7);
      const denied = { code: "42501" };
      await expect(db.delete(activity)).rejects.toMatchObject(denied);
      await expect(db.update(activity).set({ verb: "changed" })).rejects.toMatchObject(denied);
      expect(await db.select().from(activity)).toHaveLength(count);
    } finally {
      await db.execute(sql`grant update, delete on table activity to current_user`);
    }
  });

  it("depends on nothing the application changes or removes", () => {
    // The deployment plan also withholds these privileges on activity from the runtime role.
    const sources = ["app", "lib", "scripts"].flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => join(root, file)),
    );
    expect(sources.length).toBeGreaterThan(100);
    for (const file of sources)
      expect(readFileSync(file, "utf8"), file).not.toMatch(
        /\.(update|delete)\((activity|person)\)|(delete from|update|truncate)\s+"?activity\b/i,
      );
    const plan = readFileSync("docs/planning/deployment-readiness.md", "utf8");
    expect(plan).toContain("REVOKE UPDATE, DELETE ON TABLE activity FROM workspace_app;");
  });

  it("ignores ordinary and leadership members, and refuses an already linked wallet", async () => {
    await addPerson("Leader", "leadership");
    const linked = await addPerson("Linked");
    await apply(FIRST);
    await db.insert(walletIdentity).values({ memberId: linked, address: FIRST });
    await expect(bootstrapAdministrator(FIRST)).rejects.toThrow("already belongs");
    await db.delete(walletIdentity);
    await bootstrapAdministrator(FIRST);
    expect(await administrators()).toHaveLength(1);
  });

  it("rolls everything back when the audit cannot be written", async () => {
    await apply(FIRST);
    await db.execute(
      sql`alter table activity add constraint test_reject check (verb not like 'account.%')`,
    );
    try {
      await expect(bootstrapAdministrator(FIRST)).rejects.toThrow();
    } finally {
      await db.execute(sql`alter table activity drop constraint test_reject`);
    }
    expect(await db.select().from(person)).toEqual([]);
    expect(await db.select().from(walletIdentity)).toEqual([]);
    expect((await db.select().from(accessRequest))[0]?.status).toBe("pending");
  });

  it.each([
    ["different wallets", [FIRST, SECOND]],
    ["the same wallet", [FIRST, FIRST]],
  ])("creates exactly one administrator when two runs overlap for %s", async (label, wallets) => {
    for (const wallet of new Set(wallets)) await apply(wallet);
    let runs: Promise<PromiseSettledResult<string>[]> | undefined;
    // Hold the administrator-set lock until both runs are provably queued on a lock.
    await db.transaction(async (tx) => {
      await lockAdministratorSet(tx);
      runs = Promise.allSettled(wallets.map((wallet) => bootstrapAdministrator(wallet)));
      for (let attempt = 0; ; attempt += 1) {
        const { rows } = await db.execute<{ n: number }>(
          sql`select count(*)::int as n from pg_locks l join pg_database d on d.oid = l.database
              where not l.granted and d.datname = current_database()`,
        );
        // The same wallet queues its second run on the request row, visible as a transaction lock.
        const expected = label === "the same wallet" ? 1 : 2;
        if ((rows[0]?.n ?? 0) >= expected) break;
        if (attempt > 200) throw new Error("The runs never queued.");
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
    });
    const results = (await runs) ?? [];
    expect(results.map((result) => result.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(await administrators()).toHaveLength(1);
    expect(await db.select().from(person)).toHaveLength(1);
    expect(
      (await db.select().from(activity)).filter((row) => row.verb.startsWith("account.")),
    ).toHaveLength(1);
  });

  it("is not reachable from any route, page or action", () => {
    const files = readdirSync("app", { recursive: true, encoding: "utf8" }).filter((file) =>
      /\.tsx?$/.test(file),
    );
    expect(files.length).toBeGreaterThan(50);
    for (const file of files)
      expect(readFileSync(join("app", file), "utf8"), file).not.toMatch(/auth\/bootstrap/);
  });
});

describe("bootstrap command", () => {
  const run = (...args: string[]) =>
    new Promise<{ code: number; output: string }>((resolve) => {
      execFile(
        "node_modules/.bin/tsx",
        ["scripts/bootstrap-administrator.ts", ...args],
        { env: process.env },
        (error, stdout, stderr) =>
          resolve({ code: error ? Number(error.code) : 0, output: stdout + stderr }),
      );
    });

  it("previews first, needs the matching confirmation, then runs once", async () => {
    await apply(FIRST);
    const secret = `0x${"5e".repeat(32)}`;
    const [preview, mismatch, pastedKey, noArguments] = await Promise.all([
      run(FIRST),
      run(FIRST, "--confirm", "ffffff"),
      run(secret),
      run(),
    ]);
    expect(preview).toMatchObject({ code: 0 });
    expect(preview.output).toContain("Nothing was changed");
    expect(preview.output).toContain("--confirm a1a1a1");
    expect(mismatch).toMatchObject({ code: 1 });
    expect(pastedKey.code).toBe(1);
    expect(pastedKey.output).not.toContain("5e5e");
    expect(noArguments.output).toContain("Use: pnpm admin:bootstrap");
    expect(await administrators()).toEqual([]);

    expect(await run(FIRST, "--confirm", "A1A1A1")).toMatchObject({ code: 0 });
    expect(await administrators()).toHaveLength(1);
    const again = await run(FIRST, "--confirm", "a1a1a1");
    expect(again.code).toBe(1);
    expect(again.output).toContain("already exists");
  }, 30_000);
});
