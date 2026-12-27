import { activity } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";

/**
 * Only identifiers and role/status codes enter this audit envelope, never private text.
 * `textFields` names changed free-text fields (for example meeting notes) without their values.
 */
export async function recordWorkspaceActivity(
  tx: PolicyTransaction,
  /** Null only for operator commands, which no member performs. */
  actorId: string | null,
  subjectType:
    | "project"
    | "task"
    | "meeting"
    | "decision"
    | "member"
    | "position"
    | "access_request",
  subjectId: string,
  verb: string,
  changes: Record<string, { previous: string | null; next: string | null }>,
  textFields: string[] = [],
) {
  const fields = [...Object.keys(changes), ...textFields];
  if (!fields.length) return;
  await tx.insert(activity).values({
    actorId,
    subjectType,
    subjectId,
    verb,
    payload: { fields, changes },
  });
}
