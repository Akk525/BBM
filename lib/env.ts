import { z } from "zod";
import { parseAppOrigin } from "./http/app-origin";
import {
  getWorktreeProfile,
  rejectFeatureDatabaseOutsideWorktree,
  requireWorktreeDatabaseUrl,
} from "./testing/worktree-profile";

const appOrigin = z.string().superRefine((value, context) => {
  try {
    parseAppOrigin(value);
  } catch (error) {
    context.addIssue({
      code: z.ZodIssueCode.custom,
      message: `APP_ORIGIN ${error instanceof Error ? error.message : "is invalid"}`,
    });
  }
});

export const envSchema = z.object({
  /** Canonical public origin. The only source for SIWE, same-origin checks and redirects. */
  APP_ORIGIN: appOrigin,
  /** Which proxy may name the client address (lib/http/client-ip.ts). Unset trusts no header. */
  TRUSTED_PROXY: z.enum(["none", "railway"]).default("none"),
  DATABASE_URL: z.string().url(),
  AUTH_STATE_SECRET: z.string().min(32),
  MAINNET_RPC_URL: z.string().url(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

/** Names each invalid setting without printing any value, because some are secrets. */
export function parseEnv(source: Record<string, string | undefined>) {
  const result = envSchema.safeParse(source);
  if (result.success) return result.data;
  const problems = result.error.issues.map(({ path, code, message }) =>
    code === "custom" ? message : `${path.join(".")} is missing or invalid`,
  );
  throw new Error(`Invalid configuration: ${problems.join("; ")}.`);
}

/**
 * Validated process environment. Parsed once at module load; throws immediately
 * on a missing or malformed key. `.env.example` is the source of truth for the
 * key list.
 */
export const env = parseEnv(process.env);
const profile = getWorktreeProfile();
if (profile) {
  requireWorktreeDatabaseUrl(profile, env.NODE_ENV === "test" ? "test" : "demo", env.DATABASE_URL);
} else {
  rejectFeatureDatabaseOutsideWorktree(env.DATABASE_URL);
}

export type Env = z.infer<typeof envSchema>;
