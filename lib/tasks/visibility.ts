import { db } from "@/db/client";
import { projectTask, workspaceMeeting } from "@/db/schema";
import { boardReaderScope, scopeReadableMeetings } from "@/lib/authz/board";
import type { Principal } from "@/lib/authz/policy";
import { and, eq, exists, isNull, or, sql } from "drizzle-orm";

/**
 * Board confidentiality layered on top of the existing project/vertical task read
 * scope. It never widens access: ordinary and published tasks keep their normal
 * scope; restricted board-derived tasks additionally require board read authority.
 */
export function taskConfidentialityScope(principal: Principal) {
  return or(
    isNull(projectTask.boardVisibility),
    eq(projectTask.boardVisibility, "published"),
    boardReaderScope(principal),
  );
}

/** True when the viewer may see the task's originating meeting (provenance). */
export function taskSourceVisible(principal: Principal) {
  return sql<boolean>`${exists(
    db
      .select({ id: workspaceMeeting.id })
      .from(workspaceMeeting)
      .where(and(eq(workspaceMeeting.id, projectTask.meetingId), scopeReadableMeetings(principal))),
  )}`;
}

type TaskProvenance = {
  meetingId: string | null;
  boardVisibility: "restricted" | "published" | null;
  publishedAt: Date | null;
  publishedBy: string | null;
};

/**
 * Removes provenance a viewer may not see. Without source access a published task
 * is indistinguishable from an ordinary task: no meeting ID, no board markers.
 */
export function redactTaskProvenance<T extends TaskProvenance>(task: T, sourceVisible: boolean): T {
  if (sourceVisible) return task;
  return { ...task, meetingId: null, boardVisibility: null, publishedAt: null, publishedBy: null };
}
