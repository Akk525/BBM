import { project, projectTask } from "@/db/schema";
import { type Principal, scopeReadableProjects } from "@/lib/authz/policy";
import { and, eq, isNull } from "drizzle-orm";
import { taskConfidentialityScope } from "./visibility";

/** Apply with the canonical project and task tables in scope. */
export function scopeReadableProjectTasks(principal: Principal, historical = false) {
  return and(
    eq(project.id, projectTask.projectId),
    historical ? undefined : isNull(project.archivedAt),
    historical ? undefined : isNull(projectTask.archivedAt),
    taskConfidentialityScope(principal),
    scopeReadableProjects(principal),
  );
}
