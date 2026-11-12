import type { projectTask } from "@/db/schema";

/** One persisted row is reused by every view. The SQL table keeps its legacy name. */
export type Task = typeof projectTask.$inferSelect;
export const boardStatuses = ["todo", "in_progress", "blocked", "done"] as const;
export type TaskStatus = Task["status"];
export type BoardTask = Omit<Task, "createdAt" | "updatedAt" | "archivedAt"> & {
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
  teamName: string;
  projectName: string | null;
  assigneeName: string | null;
  canEdit: boolean;
};
export function matchesTaskFilters(
  task: BoardTask,
  filters: { assignee: string; priority: string; due: string },
  today: string,
) {
  if (
    filters.assignee &&
    (filters.assignee === "unassigned"
      ? task.assigneeId !== null
      : task.assigneeId !== filters.assignee)
  )
    return false;
  if (filters.priority && task.priority !== filters.priority) return false;
  if (!filters.due) return true;
  if (filters.due === "none") return !task.dueDate;
  if (!task.dueDate) return false;
  if (filters.due === "overdue") return task.dueDate < today && task.status !== "done";
  if (filters.due === "today") return task.dueDate === today;
  const end = new Date(`${today}T00:00:00Z`);
  end.setUTCDate(end.getUTCDate() + 7);
  return task.dueDate >= today && task.dueDate <= end.toISOString().slice(0, 10);
}
