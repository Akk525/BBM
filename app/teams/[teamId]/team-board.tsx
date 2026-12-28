"use client";
import { Avatar, Badge, EmptyState, ScrollRegion } from "@/app/components/ui";
import {
  type BoardTask,
  type TaskStatus,
  boardStatuses,
  matchesTaskFilters,
} from "@/lib/tasks/model";
import { date, label, timestamp } from "@/lib/workspace/presentation";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon, PlusIcon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { type FormEvent, useEffect, useId, useRef, useState } from "react";

type Person = { id: string; name: string };
type Project = { id: string; name: string };
export function TeamBoard({
  teamId,
  teamName,
  tasks: initialTasks,
  people,
  projects,
  projectMembers,
  canCreate,
  initialTask,
  today,
}: {
  teamId: string;
  teamName: string;
  tasks: BoardTask[];
  people: Person[];
  projects: Project[];
  projectMembers: { projectId: string; memberId: string; name: string; role: string }[];
  canCreate: boolean;
  initialTask?: string;
  today: string;
}) {
  const router = useRouter();
  const projectFieldId = useId();
  const [tasks, setTasks] = useState(initialTasks);
  useEffect(() => setTasks(initialTasks), [initialTasks]);
  const [filters, setFilters] = useState({ assignee: "", priority: "", due: "" });
  const [selectedId, setSelectedId] = useState<string | null>(initialTask ?? null);
  const [creating, setCreating] = useState(false);
  const [newStatus, setNewStatus] = useState<TaskStatus>("todo");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [dragging, setDragging] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const trigger = useRef<HTMLElement | null>(null);
  const heading = useRef<HTMLHeadingElement | null>(null);
  const selected = tasks.find((task) => task.id === selectedId);
  const open = creating || Boolean(selected);
  const [projectId, setProjectId] = useState(
    initialTasks.find((task) => task.id === initialTask)?.projectId ?? "",
  );
  const assignees = projectId
    ? projectMembers
        .filter(
          (entry) => entry.projectId === projectId && ["lead", "contributor"].includes(entry.role),
        )
        .map((entry) => ({ id: entry.memberId, name: entry.name }))
    : people;
  const filterPeople = [
    ...new Map(
      [...people, ...projectMembers.map((entry) => ({ id: entry.memberId, name: entry.name }))].map(
        (person) => [person.id, person],
      ),
    ).values(),
  ];
  const visible = tasks.filter((task) => matchesTaskFilters(task, filters, today));
  const canAdd = canCreate || projects.length > 0;
  const updateLocation = (id: string | null) => {
    const params = new URLSearchParams(window.location.search);
    params.set("tab", "board");
    if (id) params.set("task", id);
    else params.delete("task");
    window.history.replaceState(null, "", `${window.location.pathname}?${params}`);
  };
  const close = () => {
    if (!pending) {
      setCreating(false);
      setSelectedId(null);
      setError("");
      updateLocation(null);
    }
  };
  const create = (status: TaskStatus, button: HTMLElement) => {
    trigger.current = button;
    setNewStatus(status);
    setSelectedId(null);
    setCreating(true);
    setProjectId(canCreate ? "" : (projects[0]?.id ?? ""));
    setError("");
  };
  const inspect = (task: BoardTask, button: HTMLElement) => {
    trigger.current = button;
    setSelectedId(task.id);
    setCreating(false);
    setProjectId(task.projectId ?? "");
    setError("");
    updateLocation(task.id);
  };
  async function request(body: unknown) {
    const response = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error ?? "Could not save. Refresh and try again.");
    return result as { task?: BoardTask; archived?: boolean };
  }
  async function move(task: BoardTask, status: TaskStatus) {
    if (pending || !task.canEdit || task.status === status) return;
    setPending(true);
    setError("");
    setNotice("");
    try {
      const result = await request({
        action: "status",
        id: task.id,
        status,
        expectedStatus: task.status,
      });
      if (result.task)
        setTasks((previous) =>
          previous.map((row) => (row.id === task.id ? (result.task as BoardTask) : row)),
        );
      setNotice(`${task.title} moved to ${label(status)}.`);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not move task.");
      router.refresh();
    } finally {
      setPending(false);
      setDragging(null);
      setOver(null);
    }
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget);
    const data = {
      ...Object.fromEntries(form),
      teamId,
      projectId,
      ...(!selected ? { meetingId: "" } : {}),
      ...(selected ? { expectedUpdatedAt: selected.updatedAt } : {}),
    };
    setPending(true);
    setError("");
    try {
      const result = await request({ action: "save", id: selected?.id, data });
      if (result.task)
        setTasks((previous) =>
          selected
            ? previous.map((row) => (row.id === selected.id ? (result.task as BoardTask) : row))
            : [...previous, result.task as BoardTask],
        );
      setNotice(selected ? "Task saved." : "Task created.");
      setCreating(false);
      setSelectedId(null);
      updateLocation(null);
      router.refresh();
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not save task.");
    } finally {
      setPending(false);
    }
  }
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) close();
      }}
    >
      <section className="team-board" aria-label={`${teamName} task board`} aria-busy={pending}>
        <div className="board-heading">
          <div>
            <h2 ref={heading} tabIndex={-1}>
              Vertical board
            </h2>
            <p>Shared tasks and ownership. Drag to move, or open a task to change its status.</p>
          </div>
          {canAdd ? (
            <button
              type="button"
              className="button button-primary"
              disabled={pending}
              onClick={(event) => create("todo", event.currentTarget)}
            >
              <PlusIcon aria-hidden="true" />
              New task
            </button>
          ) : null}
        </div>
        <div className="board-filters">
          <label>
            <span className="sr-only">Assignee</span>
            <select
              value={filters.assignee}
              onChange={(event) => setFilters({ ...filters, assignee: event.target.value })}
            >
              <option value="">All assignees</option>
              <option value="unassigned">Unassigned</option>
              {filterPeople.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Priority</span>
            <select
              value={filters.priority}
              onChange={(event) => setFilters({ ...filters, priority: event.target.value })}
            >
              <option value="">All priorities</option>
              {["low", "medium", "high"].map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Due date (UTC)</span>
            <select
              value={filters.due}
              onChange={(event) => setFilters({ ...filters, due: event.target.value })}
            >
              <option value="">Any due date</option>
              <option value="overdue">Overdue, unfinished</option>
              <option value="today">Today</option>
              <option value="week">Next 7 days</option>
              <option value="none">No due date</option>
            </select>
          </label>
          {Object.values(filters).some(Boolean) ? (
            <button
              type="button"
              className="button button-secondary"
              onClick={() => setFilters({ assignee: "", priority: "", due: "" })}
            >
              Clear filters
            </button>
          ) : null}
        </div>
        <div className="board-feedback">
          <output aria-live="polite">
            {pending ? "Saving task…" : notice || `${visible.length} of ${tasks.length} tasks`}
          </output>
          {!open && error ? (
            <p role="alert" className="field-error">
              {error}
            </p>
          ) : null}
        </div>
        {tasks.length > 0 && !visible.length ? (
          <EmptyState
            title="No matching tasks"
            description="Change the board filters to see more tasks."
          />
        ) : null}
        <ScrollRegion label="Task columns, scroll horizontally to see every status">
          <div className="kanban-columns">
            {boardStatuses.map((status) => {
              // Keep legacy review tasks visible with their actual state; they are not silently migrated.
              const cards = visible.filter(
                (task) =>
                  task.status === status ||
                  (status === "in_progress" && task.status === "in_review"),
              );
              return (
                <section
                  key={status}
                  className="kanban-column"
                  data-over={over === status || undefined}
                  aria-label={`${label(status)} column`}
                  onDragOver={(event) => {
                    if (dragging && !pending) {
                      event.preventDefault();
                      event.dataTransfer.dropEffect = "move";
                      setOver(status);
                    }
                  }}
                  onDragLeave={(event) => {
                    if (
                      !(event.relatedTarget instanceof Node) ||
                      !event.currentTarget.contains(event.relatedTarget)
                    )
                      setOver(null);
                  }}
                  onDrop={(event) => {
                    event.preventDefault();
                    const task = tasks.find((task) => task.id === dragging);
                    if (task) void move(task, status);
                    setDragging(null);
                    setOver(null);
                  }}
                >
                  <div className="kanban-column-heading">
                    <h3>
                      {label(status)} <span>{cards.length}</span>
                    </h3>
                    {canAdd ? (
                      <button
                        className="icon-button"
                        type="button"
                        disabled={pending}
                        aria-label={`Add task to ${label(status)}`}
                        onClick={(event) => create(status, event.currentTarget)}
                      >
                        <PlusIcon />
                      </button>
                    ) : null}
                  </div>
                  <div className="kanban-cards">
                    {cards.map((task) => (
                      <article
                        key={task.id}
                        className="kanban-card"
                        draggable={task.canEdit && !pending}
                        data-dragging={dragging === task.id || undefined}
                        onDragStart={(event) => {
                          if (!task.canEdit || pending) {
                            event.preventDefault();
                            return;
                          }
                          event.dataTransfer.setData("text/plain", task.id);
                          event.dataTransfer.effectAllowed = "move";
                          setDragging(task.id);
                        }}
                        onDragEnd={() => {
                          setDragging(null);
                          setOver(null);
                        }}
                      >
                        <button
                          type="button"
                          className="task-open"
                          aria-label={`Open task: ${task.title}`}
                          onClick={(event) => inspect(task, event.currentTarget)}
                        >
                          <strong>{task.title}</strong>
                        </button>
                        {task.projectName ? (
                          <small className="task-project">{task.projectName}</small>
                        ) : null}
                        <div className="task-card-meta">
                          <Badge>{label(task.priority)}</Badge>
                          {task.status === "in_review" ? <Badge>In review</Badge> : null}
                          {task.dueDate ? (
                            <time
                              dateTime={task.dueDate}
                              data-overdue={
                                (task.dueDate < today && task.status !== "done") || undefined
                              }
                            >
                              {date(task.dueDate)}
                            </time>
                          ) : null}
                        </div>
                        <div className="task-assignee">
                          {task.assigneeName ? (
                            <>
                              <Avatar name={task.assigneeName} />
                              <span>{task.assigneeName}</span>
                            </>
                          ) : (
                            <span className="muted">Unassigned</span>
                          )}
                          {!task.canEdit ? <small>Read only</small> : null}
                        </div>
                      </article>
                    ))}
                  </div>
                  {!cards.length ? (
                    <p className="kanban-empty">
                      {tasks.length && Object.values(filters).some(Boolean)
                        ? "No matching tasks"
                        : "Nothing here"}
                    </p>
                  ) : null}
                </section>
              );
            })}
          </div>
        </ScrollRegion>
        {tasks.some((task) => task.status === "in_review") ? (
          <p className="report-note">
            Existing In review tasks appear in In progress with their review label.
          </p>
        ) : null}
        {!canAdd ? (
          <p className="report-note">
            Your access allows reading this board. Task editing follows vertical and project
            permissions.
          </p>
        ) : null}
      </section>
      <Dialog.Portal>
        <Dialog.Overlay className="drawer-overlay" />
        <Dialog.Content
          className="record-drawer task-drawer"
          onEscapeKeyDown={(event) => {
            if (pending) event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            if (pending) event.preventDefault();
          }}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            if (trigger.current?.isConnected) trigger.current.focus();
            else heading.current?.focus();
          }}
        >
          <div className="record-drawer-header">
            <div>
              <span className="eyebrow">{teamName}</span>
              <Dialog.Title>{creating ? "New task" : "Task details"}</Dialog.Title>
            </div>
            <Dialog.Close asChild>
              <button
                type="button"
                className="icon-button"
                aria-label="Close task panel"
                disabled={pending}
              >
                <Cross2Icon />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description className="drawer-description">
            {creating
              ? "Create a shared task on this vertical’s board."
              : "One task, shared across the records it belongs to."}
          </Dialog.Description>
          <form
            key={selected?.id ?? `new-${newStatus}`}
            className="crm-form task-editor"
            onSubmit={save}
          >
            <fieldset disabled={pending || Boolean(selected && !selected.canEdit)}>
              <label>
                Title
                <input name="title" defaultValue={selected?.title} required maxLength={160} />
              </label>
              <label>
                Description
                <textarea
                  name="description"
                  defaultValue={selected?.description}
                  rows={5}
                  maxLength={12000}
                />
              </label>
              <div className="task-field-pair">
                <label>
                  Status
                  <select name="status" defaultValue={selected?.status ?? newStatus}>
                    {[
                      ...boardStatuses,
                      ...(selected?.status === "in_review" ? ["in_review" as const] : []),
                    ].map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Priority
                  <select name="priority" defaultValue={selected?.priority ?? "medium"}>
                    {["low", "medium", "high"].map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label htmlFor={projectFieldId}>
                Project
                <select
                  id={projectFieldId}
                  value={projectId}
                  onChange={(event) => setProjectId(event.target.value)}
                >
                  {/* A vertical-only task always offers this, or the browser would show another project. */}
                  {canCreate || (selected && !selected.projectId) ? (
                    <option value="">No project</option>
                  ) : null}
                  {selected?.projectId &&
                  !projects.some((project) => project.id === selected.projectId) ? (
                    <option value={selected.projectId}>{selected.projectName}</option>
                  ) : null}
                  {projects.map((project) => (
                    <option key={project.id} value={project.id}>
                      {project.name}
                    </option>
                  ))}
                </select>
              </label>
              {selected && projectId !== (selected.projectId ?? "") ? (
                <label className="archive-confirm">
                  <input type="checkbox" name="confirmAudience" /> Confirm the selected task
                  audience
                </label>
              ) : null}

              <label>
                <span className="sr-only">Assignee</span>
                <select key={projectId} name="assigneeId" defaultValue={selected?.assigneeId ?? ""}>
                  <option value="">Unassigned</option>
                  {selected?.assigneeId &&
                  !assignees.some((person) => person.id === selected.assigneeId) ? (
                    <option value={selected.assigneeId} disabled>
                      {selected.assigneeName} (no longer eligible)
                    </option>
                  ) : null}
                  {assignees.map((person) => (
                    <option key={person.id} value={person.id}>
                      {person.name}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Due date (UTC)
                <input type="date" name="dueDate" defaultValue={selected?.dueDate ?? ""} />
              </label>
            </fieldset>
            {error ? (
              <p className="field-error" role="alert">
                {error}
              </p>
            ) : null}
            {!selected || selected.canEdit ? (
              <button className="button button-primary" type="submit" disabled={pending}>
                {pending ? "Saving…" : creating ? "Create task" : "Save task"}
              </button>
            ) : (
              <p className="report-note">You have read-only access to this task.</p>
            )}
          </form>
          {selected ? (
            <dl className="task-timestamps">
              <div>
                <dt>Created</dt>
                <dd>{timestamp(new Date(selected.createdAt))}</dd>
              </div>
              <div>
                <dt>Updated</dt>
                <dd>{timestamp(new Date(selected.updatedAt))}</dd>
              </div>
            </dl>
          ) : null}
          <div className="record-drawer-footer">
            <span className="muted">Responsible vertical: {teamName}</span>
            <Dialog.Close asChild>
              <button className="button button-secondary" disabled={pending} type="button">
                Done
              </button>
            </Dialog.Close>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
