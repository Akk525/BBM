import { z } from "zod";

export const envSchema = z.object({
  DATABASE_URL: z.string().url(),
  AUTH_STATE_SECRET: z.string().min(32),
  MAINNET_RPC_URL: z.string().url(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

/**
 * Validated process environment. Parsed once at module load; throws immediately
 * on a missing or malformed key. `.env.example` is the source of truth for the
 * key list.
 */
export const env = envSchema.parse(process.env);

export type Env = z.infer<typeof envSchema>;
