import { project, projectTask } from "@/db/schema";
import { type Principal, scopeReadableProjects } from "@/lib/authz/policy";
import { and, eq, isNull } from "drizzle-orm";

/** Apply with the canonical project and task tables in scope. */
export function scopeReadableProjectTasks(principal: Principal) {
  return and(
    eq(project.id, projectTask.projectId),
    isNull(project.archivedAt),
    isNull(projectTask.archivedAt),
    scopeReadableProjects(principal),
  );
}
