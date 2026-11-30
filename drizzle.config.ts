import "dotenv/config";
import { defineConfig } from "drizzle-kit";
import { env } from "./lib/env";
import { getWorktreeProfile } from "./lib/testing/worktree-profile";

if (getWorktreeProfile() && !["generate", "check"].includes(process.argv[2] ?? "")) {
  throw new Error("Use pnpm worktree migrate for database changes in feature worktrees.");
}

export default defineConfig({
  schema: "./db/schema/index.ts",
  out: "./db/migrations",
  dialect: "postgresql",
  dbCredentials: { url: env.DATABASE_URL },
});
