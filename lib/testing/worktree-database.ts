import type { Pool } from "pg";
import type { WorktreeProfile } from "./worktree-profile";

const safety = {
  demo: { schema: "bum_demo_safety", purpose: "BUM synthetic Stage 2 demo only" },
  test: { schema: "bum_test_safety", purpose: "BUM disposable tests only" },
} as const;

export async function verifyWorktreeDatabase(
  pool: Pool,
  profile: WorktreeProfile,
  kind: keyof typeof safety,
): Promise<void> {
  const { schema, purpose } = safety[kind];
  const result = await pool.query(
    `SELECT 1 FROM ${schema}.marker, ${schema}.profile WHERE purpose = $1 AND name = $2`,
    [purpose, profile.name],
  );
  if (result.rowCount !== 1) {
    throw new Error(`${profile.name} ${kind} database purpose or profile marker is missing.`);
  }
}
