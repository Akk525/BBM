import { activity } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";

/** Only identifiers and role/status codes enter this audit envelope, never private text. */
export async function recordWorkspaceActivity(
  tx: PolicyTransaction,
  actorId: string,
  subjectType: "project" | "task",
  subjectId: string,
  verb: string,
  changes: Record<string, { previous: string | null; next: string | null }>,
) {
  if (!Object.keys(changes).length) return;
  await tx.insert(activity).values({
    actorId,
    subjectType,
    subjectId,
    verb,
    payload: { fields: Object.keys(changes), changes },
  });
}
