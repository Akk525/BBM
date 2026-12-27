import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { Pool } from "pg";
import { requireStage2Checkout } from "../lib/testing/worktree-profile";

requireStage2Checkout();

// Fixed loopback-only addresses for the separately provisioned disposable cluster.
const urls = {
  demo: "postgresql://bum_stage2_demo:synthetic-demo-only@127.0.0.1:55483/bum_stage2_demo",
  test: "postgresql://bum_stage2_test:synthetic-test-only@127.0.0.1:55483/bum_stage2_test",
};
const action = process.argv[2];
if (!["setup", "test", "dev", "build", "start", "generate", "migrate"].includes(action ?? "")) {
  throw new Error(
    "Use stage2:setup, stage2:migrate, stage2:generate, stage2:test, stage2:dev, stage2:build, or stage2:start.",
  );
}

async function verify(kind: "demo" | "test") {
  const pool = new Pool({ connectionString: urls[kind] });
  try {
    const schema = kind === "demo" ? "bum_demo_safety" : "bum_test_safety";
    const purpose =
      kind === "demo" ? "BUM synthetic Stage 2 demo only" : "BUM disposable tests only";
    const result = await pool.query(`SELECT purpose FROM ${schema}.marker WHERE purpose = $1`, [
      purpose,
    ]);
    if (result.rowCount !== 1) throw new Error("Disposable database marker missing.");
  } finally {
    await pool.end();
  }
}

function run(args: string[], kind: "demo" | "test" = "demo") {
  const result = spawnSync("pnpm", args, {
    stdio: "inherit",
    env: {
      ...process.env,
      DATABASE_URL: urls[kind],
      TEST_DATABASE_URL: urls.test,
      // Open the app at this address. Set APP_ORIGIN when passing another --port.
      APP_ORIGIN: process.env.APP_ORIGIN ?? "http://localhost:3000",
      AUTH_STATE_SECRET: randomBytes(32).toString("hex"),
      MAINNET_RPC_URL: "https://ethereum-rpc.publicnode.com",
      NODE_ENV:
        action === "test"
          ? "test"
          : action === "build" || action === "start"
            ? "production"
            : "development",
    },
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

if (action === "setup") {
  // Verify both before migrating either. Never load a user's application URL.
  await verify("demo");
  await verify("test");
  run(["db:migrate"]);
  run(["db:migrate"], "test");
  run(["exec", "tsx", "scripts/stage2-seed.ts"]);
} else if (action === "migrate") {
  await verify("demo");
  await verify("test");
  run(["db:migrate"]);
  run(["db:migrate"], "test");
} else if (action === "generate") {
  await verify("demo");
  run(["db:generate", "--name", "workspace_modules"]);
} else if (action === "test") {
  await verify("test");
  run(["test", ...process.argv.slice(3)], "test");
} else {
  await verify("demo");
  run([action ?? "dev", ...process.argv.slice(3)]);
}
