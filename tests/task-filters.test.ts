import { type BoardTask, matchesTaskFilters } from "@/lib/tasks/model";
import { describe, expect, it } from "vitest";
const task = {
  assigneeId: "avery",
  priority: "high",
  dueDate: "2026-11-11",
  status: "todo",
} as BoardTask;
const filters = { assignee: "", priority: "", due: "" };
describe("board filters", () => {
  it("combines assignee and priority, including unassigned tasks", () => {
    expect(
      matchesTaskFilters(task, { ...filters, assignee: "avery", priority: "high" }, "2026-11-11"),
    ).toBe(true);
    expect(
      matchesTaskFilters(task, { ...filters, assignee: "blake", priority: "high" }, "2026-11-11"),
    ).toBe(false);
    expect(
      matchesTaskFilters(
        { ...task, assigneeId: null },
        { ...filters, assignee: "unassigned" },
        "2026-11-11",
      ),
    ).toBe(true);
    expect(matchesTaskFilters(task, { ...filters, priority: "low" }, "2026-11-11")).toBe(false);
  });
  it("uses UTC date boundaries, excludes completed overdue tasks and handles missing due dates", () => {
    const today = "2026-11-12";
    expect(matchesTaskFilters(task, { ...filters, due: "overdue" }, today)).toBe(true);
    expect(
      matchesTaskFilters({ ...task, status: "done" }, { ...filters, due: "overdue" }, today),
    ).toBe(false);
    expect(matchesTaskFilters(task, { ...filters, due: "today" }, "2026-11-11")).toBe(true);
    expect(
      matchesTaskFilters({ ...task, dueDate: "2026-11-19" }, { ...filters, due: "week" }, today),
    ).toBe(true);
    expect(
      matchesTaskFilters({ ...task, dueDate: "2026-11-20" }, { ...filters, due: "week" }, today),
    ).toBe(false);
    expect(matchesTaskFilters({ ...task, dueDate: null }, { ...filters, due: "none" }, today)).toBe(
      true,
    );
  });
});
