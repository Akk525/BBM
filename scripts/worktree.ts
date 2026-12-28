import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { parse } from "dotenv";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { verifyWorktreeDatabase } from "../lib/testing/worktree-database";
import {
  requireWorktreeDatabaseUrl,
  requireWorktreeProfile,
  worktreeStateDirectory,
} from "../lib/testing/worktree-profile";

const profile = requireWorktreeProfile();
const [action, ...args] = process.argv.slice(2);
if (
  !action ||
  ![
    "setup",
    "migrate",
    "generate",
    "test",
    "dev",
    "build",
    "replay",
    "hosted-auth",
    "save-dialogs",
  ].includes(action)
) {
  throw new Error(
    "Use pnpm worktree setup, migrate, generate, test, dev, build, replay, hosted-auth, or save-dialogs.",
  );
}
if (args.length && action !== "test" && action !== "generate") {
  throw new Error("Only test and generate accept additional arguments.");
}

// Read only the assigned profile's local configuration. Do not inherit database
// credentials, libpq settings, or application secrets from the caller.
const local = parse(readFileSync(join(worktreeStateDirectory(profile), "environment")));
const demo = requireWorktreeDatabaseUrl(profile, "demo", local.DATABASE_URL);
const test = requireWorktreeDatabaseUrl(profile, "test", local.TEST_DATABASE_URL);
const authSecret = local.AUTH_STATE_SECRET;
if (!authSecret || !/^[a-f0-9]{64}$/.test(authSecret)) {
  throw new Error("Missing or invalid worktree authentication secret.");
}
// Either loopback name works, but they are different origins: open exactly the one configured.
const origins = ["localhost", "127.0.0.1"].map((host) => `http://${host}:${profile.appPort}`);
const origin = process.env.APP_ORIGIN ?? origins[0];
if (!origin || !origins.includes(origin)) {
  throw new Error(`APP_ORIGIN must be ${origins.join(" or ")} in this worktree.`);
}
for (const name of Object.keys(process.env)) {
  if (name.startsWith("PG")) delete process.env[name];
}

async function withDatabase(
  kind: "demo" | "test",
  operation?: (pool: Pool) => Promise<void>,
): Promise<void> {
  const pool = new Pool({ connectionString: kind === "demo" ? demo : test });
  try {
    await verifyWorktreeDatabase(pool, profile, kind);
    await operation?.(pool);
  } finally {
    await pool.end();
  }
}

function run(command: string[], database = demo): void {
  const result = spawnSync("pnpm", command, {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: database,
      TEST_DATABASE_URL: test,
      APP_ORIGIN: origin,
      TRUSTED_PROXY: action === "hosted-auth" ? "railway" : "none",
      AUTH_STATE_SECRET: authSecret,
      MAINNET_RPC_URL: "https://ethereum-rpc.publicnode.com",
      NODE_ENV:
        action === "test"
          ? "test"
          : ["build", "hosted-auth", "save-dialogs"].includes(action ?? "")
            ? "production"
            : "development",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

switch (action) {
  case "setup":
  case "migrate": {
    // Check both targets before writing either, then check each again on use.
    await withDatabase("demo");
    await withDatabase("test");
    const apply = async (pool: Pool) =>
      migrate(drizzle(pool), { migrationsFolder: "db/migrations" });
    await withDatabase("demo", apply);
    await withDatabase("test", apply);
    if (action === "setup") run(["exec", "tsx", "scripts/stage2-seed.ts"]);
    break;
  }
  case "replay": {
    await withDatabase("test");
    process.env.WORKTREE_REPLAY_DATABASE_URL = requireWorktreeDatabaseUrl(
      profile,
      "replay",
      local.WORKTREE_REPLAY_DATABASE_URL,
    );
    run(["exec", "tsx", "scripts/slice01-replay.ts"]);
    break;
  }
  case "test":
    await withDatabase("test");
    run(["test", ...args], test);
    break;
  case "generate":
    run(["db:generate", ...args]);
    break;
  case "dev":
    await withDatabase("demo");
    run(["dev", "--hostname", "127.0.0.1", "--port", String(profile.appPort)]);
    break;
  case "build":
    await withDatabase("demo");
    run(["build"]);
    break;
  case "hosted-auth":
    // Needs a current build. Drives it through a local HTTPS reverse proxy.
    await withDatabase("demo");
    run(["exec", "tsx", "scripts/hosted-auth-check.ts"]);
    break;
  case "save-dialogs":
    // Needs a current build. Saves from meeting dialogs in headless Chrome.
    await withDatabase("demo");
    run(["exec", "tsx", "tests/browser/save-dialogs.ts"]);
    break;
}
