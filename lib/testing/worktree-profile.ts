import { homedir } from "node:os";
import { join, resolve, sep } from "node:path";

const profiles = [
  { name: "codex", directory: "BUM-codex-slice-03", appPort: 3003, pgPort: 55484 },
  { name: "claude", directory: "BUM-claude-slice-04", appPort: 3004, pgPort: 55485 },
  { name: "integration", directory: "BUM-integration-cycle-01", appPort: 3005, pgPort: 55486 },
] as const;

export type WorktreeProfile = (typeof profiles)[number];
export type WorktreeDatabase = "demo" | "test" | "replay";

export function getWorktreeProfile(directory = process.cwd()): WorktreeProfile | undefined {
  const parts = resolve(directory).split(sep);
  return profiles.find((profile) => parts.includes(profile.directory));
}

export function requireWorktreeProfile(): WorktreeProfile {
  const profile = getWorktreeProfile();
  if (!profile) throw new Error("Run this command from an assigned feature worktree.");
  return profile;
}

export function requireStage2Checkout(): void {
  if (getWorktreeProfile()) {
    throw new Error("Stage 2 targets are unavailable in feature worktrees. Use pnpm worktree.");
  }
}

export function worktreeStateDirectory(profile: WorktreeProfile): string {
  return join(homedir(), ".local", "share", "boilerblockchain-worktrees", profile.name);
}

export function worktreeDatabaseName(kind: WorktreeDatabase): string {
  return kind === "replay" ? "postgres" : `bum_stage2_${kind}`;
}

export function worktreeDatabaseRole(kind: WorktreeDatabase): string {
  return kind === "replay" ? "workspace_replay" : worktreeDatabaseName(kind);
}

export function requireWorktreeDatabaseUrl(
  profile: WorktreeProfile,
  kind: WorktreeDatabase,
  value: string | undefined,
): string {
  if (!value) throw new Error(`${profile.name} requires a configured ${kind} database URL.`);
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    url.hostname !== "127.0.0.1" ||
    url.port !== String(profile.pgPort) ||
    url.pathname !== `/${worktreeDatabaseName(kind)}` ||
    url.username !== worktreeDatabaseRole(kind) ||
    !url.password ||
    url.search ||
    url.hash
  ) {
    throw new Error(`${profile.name} requires its assigned loopback ${kind} database.`);
  }
  return value;
}

export function rejectFeatureDatabaseOutsideWorktree(value: string): void {
  const port = new URL(value).port;
  if (profiles.some((profile) => String(profile.pgPort) === port)) {
    throw new Error("Use the assigned feature checkout for this database port.");
  }
}
