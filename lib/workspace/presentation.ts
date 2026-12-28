export function label(value: string) {
  if (value === "todo") return "To do";
  return value.replaceAll("_", " ").replace(/^\w/, (v) => v.toUpperCase());
}
export function date(value: Date | string | null) {
  return value
    ? new Date(
        typeof value === "string" && value.length === 10 ? `${value}T00:00:00Z` : value,
      ).toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
        timeZone: "UTC",
      })
    : "Not scheduled";
}
export function timestamp(value: Date) {
  return `${value.toLocaleString("en-US", { month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
}
export function inputInstant(value: Date) {
  return value.toISOString().slice(0, 16);
}

export function plural(count: number, noun: string) {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/** Canonical task location: project tasks on their project, vertical tasks on the vertical board. */
export function taskHref(task: { id: string; projectId: string | null; teamId: string }) {
  return task.projectId
    ? `/projects/${task.projectId}#task-${task.id}`
    : `/teams/${task.teamId}?tab=board&task=${task.id}`;
}
