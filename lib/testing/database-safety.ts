import {
  getWorktreeProfile,
  rejectFeatureDatabaseOutsideWorktree,
  requireWorktreeDatabaseUrl,
} from "./worktree-profile";

/** Test connections never fall back to the application's DATABASE_URL. */
export function requireTestDatabaseUrl(value: string | undefined): string {
  if (!value) throw new Error("TEST_DATABASE_URL is required; refusing to use application data.");
  const profile = getWorktreeProfile();
  if (profile) return requireWorktreeDatabaseUrl(profile, "test", value);
  rejectFeatureDatabaseOutsideWorktree(value);
  const url = new URL(value);
  if (
    !["postgres:", "postgresql:"].includes(url.protocol) ||
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) ||
    url.pathname !== "/bum_stage2_test" ||
    decodeURIComponent(url.username) !== "bum_stage2_test" ||
    url.search !== ""
  ) {
    throw new Error("Tests require the dedicated local bum_stage2_test database and role.");
  }
  return value;
}

export const TEST_DATABASE_MARKER = "BUM disposable tests only";
