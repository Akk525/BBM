/**
 * Visibility classes of progression audit rows (spec section 4.6), determined only from the stored
 * `(subject_type, verb)`. A future activity projection must apply the class audience AND current
 * project readability before showing a row. Unknown progression verbs fail closed.
 */
export type ProgressionAuditClass = "organizational" | "project" | "personal" | "administrative";

const PROGRESSION_PREFIXES = ["history.", "personal.", "account.", "position."];

export function isProgressionVerb(verb: string): boolean {
  return PROGRESSION_PREFIXES.some((prefix) => verb.startsWith(prefix));
}

/** Returns null for rows that are not progression audit rows. */
export function progressionAuditClass(
  subjectType: string,
  verb: string,
): ProgressionAuditClass | null {
  if (!isProgressionVerb(verb)) return null;
  if (
    subjectType === "member" &&
    (verb.startsWith("history.team.") || verb.startsWith("history.appointment."))
  )
    return "organizational";
  if (subjectType === "position" && verb.startsWith("position.")) return "organizational";
  if (subjectType === "project" && verb.startsWith("history.project.")) return "project";
  if (
    subjectType === "member" &&
    (verb.startsWith("personal.lifecycle.") || verb.startsWith("personal.profile."))
  )
    return "personal";
  return "administrative";
}
