import { z } from "zod";

const schema = z.object({
  DATABASE_URL: z.string().url(),
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
});

/**
 * Validated process environment. Parsed once at module load; throws immediately
 * on a missing or malformed key. `.env.example` is the source of truth for the
 * key list.
 */
export const env = schema.parse(process.env);

export type Env = z.infer<typeof schema>;
