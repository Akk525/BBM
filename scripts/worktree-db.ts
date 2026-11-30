import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import {
  requireWorktreeProfile,
  worktreeDatabaseName,
  worktreeDatabaseRole,
  worktreeStateDirectory,
} from "../lib/testing/worktree-profile";
import type { WorktreeDatabase } from "../lib/testing/worktree-profile";

const action = process.argv[2];
if (action !== "provision" && action !== "start") {
  throw new Error("Use pnpm worktree:db provision or start.");
}
const profile = requireWorktreeProfile();
const root = worktreeStateDirectory(profile);
const data = join(root, "data");
const socket = root;
const environment = join(root, "environment");
const pgBin = process.env.WORKTREE_PG_BIN;
const pgEnv = { ...process.env };
for (const name of Object.keys(pgEnv)) {
  if (name.startsWith("PG")) delete pgEnv[name];
}

function pg(command: string, args: string[], input?: string, quiet = false): void {
  const result = spawnSync(pgBin ? join(pgBin, command) : command, args, {
    env: pgEnv,
    input,
    stdio: [input === undefined ? "inherit" : "pipe", quiet ? "ignore" : "inherit", "inherit"],
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} failed for the ${profile.name} cluster.`);
}

function start(): void {
  // The socket directory is private. TCP requires passwords and binds to loopback.
  pg("pg_ctl", ["-D", data, "-l", join(root, "postgres.log"), "-w", "start"]);
}

if (action === "start") {
  if (!existsSync(environment)) throw new Error("Provision this worktree database first.");
  start();
} else {
  const version = spawnSync(pgBin ? join(pgBin, "postgres") : "postgres", ["--version"], {
    encoding: "utf8",
  });
  if (!version.stdout?.includes("PostgreSQL) 16.")) throw new Error("PostgreSQL 16 is required.");
  mkdirSync(dirname(root), { recursive: true, mode: 0o700 });
  // An existing directory is deliberately left alone, including partial setup.
  mkdirSync(root, { mode: 0o700 });
  pg("initdb", [
    "-D",
    data,
    "--auth-local=trust",
    "--auth-host=scram-sha-256",
    "--no-locale",
    "--encoding=UTF8",
  ]);
  writeFileSync(
    join(data, "postgresql.auto.conf"),
    `listen_addresses = '127.0.0.1'\nport = ${profile.pgPort}\nunix_socket_directories = '${socket.replaceAll("'", "''")}'\n`,
    { flag: "a" },
  );
  start();

  const secrets = {
    demo: randomBytes(32).toString("hex"),
    test: randomBytes(32).toString("hex"),
    replay: randomBytes(32).toString("hex"),
  };
  const fixture = readFileSync("scripts/stage2-init.sql", "utf8")
    .replace("synthetic-demo-only", secrets.demo)
    .replace("synthetic-test-only", secrets.test);
  const markers = (["demo", "test"] as const).map((kind) => {
    const role = worktreeDatabaseRole(kind);
    const schema = `bum_${kind}_safety`;
    return `
\\connect ${worktreeDatabaseName(kind)}
REVOKE CONNECT ON DATABASE ${worktreeDatabaseName(kind)} FROM PUBLIC;
SET ROLE ${role};
CREATE TABLE ${schema}.profile (name text PRIMARY KEY);
INSERT INTO ${schema}.profile VALUES ('${profile.name}');
RESET ROLE;
`;
  });
  const init = `${fixture}
${markers.join("\n")}
\\connect postgres
CREATE ROLE workspace_replay LOGIN CREATEDB PASSWORD '${secrets.replay}';
`;
  pg(
    "psql",
    [
      "-X",
      "-q",
      "-h",
      socket,
      "-p",
      String(profile.pgPort),
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
    ],
    init,
    true,
  );

  function url(kind: WorktreeDatabase): string {
    return `postgresql://${worktreeDatabaseRole(kind)}:${secrets[kind]}@127.0.0.1:${profile.pgPort}/${worktreeDatabaseName(kind)}`;
  }

  writeFileSync(
    environment,
    [
      `DATABASE_URL=${url("demo")}`,
      `TEST_DATABASE_URL=${url("test")}`,
      `WORKTREE_REPLAY_DATABASE_URL=${url("replay")}`,
      `AUTH_STATE_SECRET=${randomBytes(32).toString("hex")}`,
      "",
    ].join("\n"),
    { flag: "wx", mode: 0o600 },
  );
  console.log(`Provisioned ${profile.name} databases on 127.0.0.1:${profile.pgPort}.`);
}
