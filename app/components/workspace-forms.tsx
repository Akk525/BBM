import type {
  project,
  projectTask,
  team,
  workspaceDecision,
  workspaceDocument,
  workspaceEvent,
  workspaceMeeting,
} from "@/db/schema";
import { inputInstant, label } from "@/lib/workspace/presentation";
import {
  approveTaskAction,
  archiveWorkspaceAction,
  projectMemberAction,
  projectTeamAction,
  saveDecisionAction,
  saveDocumentAction,
  saveEventAction,
  saveMeetingAction,
  saveProjectAction,
  saveTaskAction,
  saveTeamAction,
  taskStatusAction,
} from "../workspace-actions";
import { FormDialog } from "./form-dialog";
import { WorkspaceForm } from "./workspace-form";
type Choice = { id: string; name: string };
function TeamChoice({
  teams,
  value,
  locked = false,
}: { teams: Choice[]; value?: string | null; locked?: boolean }) {
  return locked ? (
    <input type="hidden" name="teamId" value={value ?? ""} />
  ) : (
    <label>
      Vertical
      <select name="teamId" defaultValue={value ?? teams[0]?.id} required>
        <option value="">Choose a vertical</option>
        {teams.map((item) => (
          <option key={item.id} value={item.id}>
            {item.name}
          </option>
        ))}
      </select>
    </label>
  );
}
export function TeamForm({ record }: { record?: typeof team.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit vertical" : "New vertical"}
      trigger={record ? "Edit vertical" : "New vertical"}
      description="Set the vertical’s name and focus area."
      primary={!record}
    >
      <WorkspaceForm action={saveTeamAction} label={record ? "Save vertical" : "Create vertical"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <label>
          Name
          <input name="name" defaultValue={record?.name} maxLength={160} required />
        </label>
        <label>
          Slug
          <input
            name="slug"
            readOnly={Boolean(record)}
            defaultValue={record?.slug}
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            placeholder="research"
            maxLength={80}
            required
          />
        </label>
        <label>
          Focus
          <textarea
            name="description"
            defaultValue={record?.description}
            rows={3}
            maxLength={12000}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function ProjectForm({
  teams,
  record,
}: { teams: Choice[]; record?: typeof project.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit project" : "New project"}
      trigger={record ? "Edit project" : "New project"}
      description="Define the initiative and its lead vertical. Previous lead verticals remain collaborators until removed."
      primary={!record}
    >
      <WorkspaceForm action={saveProjectAction} label={record ? "Save project" : "Create project"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <label>
          Name
          <input name="name" defaultValue={record?.name} maxLength={160} required />
        </label>
        <label>
          Lead vertical
          <select
            name="teamId"
            defaultValue={record?.teamId ?? (record ? "" : teams[0]?.id)}
            required={!record || Boolean(record.teamId)}
          >
            <option value="">
              {record ? "Unassigned legacy ownership" : "Choose a lead vertical"}
            </option>
            {teams.map((vertical) => (
              <option key={vertical.id} value={vertical.id}>
                {vertical.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Type
          <select name="type" defaultValue={record?.type ?? "development"}>
            {["development", "research", "education", "operations"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Status
          <select name="status" defaultValue={record?.status ?? "active"}>
            {["active", "paused", "completed"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Due date
          <input name="dueDate" type="date" defaultValue={record?.dueDate ?? ""} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            defaultValue={record?.description}
            maxLength={12000}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function TaskForm({
  projects,
  people = [],
  verticals = [],
  record,
  meetingId = "",
  assigneeId = "",
}: {
  projects: Choice[];
  people?: Choice[];
  verticals?: Choice[];
  record?: typeof projectTask.$inferSelect;
  meetingId?: string;
  assigneeId?: string;
}) {
  return (
    <FormDialog
      title={record ? "Edit task" : "New task"}
      trigger={record ? "Edit task" : "New task"}
      description="Track work, ownership and a due date."
      primary={!record}
    >
      <WorkspaceForm action={saveTaskAction} label={record ? "Save task" : "Create task"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        {projects.length === 1 || record ? (
          <input type="hidden" name="projectId" value={record?.projectId ?? projects[0]?.id} />
        ) : (
          <label>
            Project
            <select name="projectId" required>
              {projects.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <input type="hidden" name="meetingId" value={record?.meetingId ?? meetingId} />
        {record ? (
          <input type="hidden" name="expectedUpdatedAt" value={record.updatedAt.toISOString()} />
        ) : null}
        {verticals.length ? (
          <label>
            Responsible vertical
            <select name="teamId" defaultValue={record?.teamId ?? verticals[0]?.id} required>
              {verticals.map((vertical) => (
                <option key={vertical.id} value={vertical.id}>
                  {vertical.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Title
          <input name="title" defaultValue={record?.title} maxLength={160} required />
        </label>
        {people.length || verticals.length ? (
          <label>
            Assignee
            <select name="assigneeId" defaultValue={record?.assigneeId ?? assigneeId}>
              <option value="">Unassigned</option>
              {people.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.name}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <input type="hidden" name="assigneeId" value={record?.assigneeId ?? assigneeId} />
        )}
        <label>
          Status
          <select name="status" defaultValue={record?.status ?? "todo"}>
            {["todo", "in_progress", "in_review", "blocked", "done"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select name="priority" defaultValue={record?.priority ?? "medium"}>
            {["low", "medium", "high"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Due date
          <input type="date" name="dueDate" defaultValue={record?.dueDate ?? ""} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            defaultValue={record?.description}
            maxLength={12000}
            rows={3}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function TaskStatus({ id, status }: { id: string; status: string }) {
  return (
    <WorkspaceForm
      action={taskStatusAction}
      label={status === "done" ? "Reopen" : "Mark done"}
      className="inline-workspace-form"
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="status" value={status === "done" ? "todo" : "done"} />
    </WorkspaceForm>
  );
}
export function ProjectVerticals({
  projectId,
  leadId,
  verticals,
  choices,
  canManage,
}: {
  projectId: string;
  leadId: string | null;
  verticals: Choice[];
  choices: Choice[];
  canManage: boolean;
}) {
  const available = choices.filter(
    (choice) => !verticals.some((vertical) => vertical.id === choice.id),
  );
  return (
    <div className="project-verticals">
      <ul className="relationship-records">
        {verticals.map((vertical) => (
          <li key={vertical.id} className="project-vertical-row">
            <span>
              <strong>{vertical.name}</strong>
              <small>{vertical.id === leadId ? "Lead vertical" : "Collaborating vertical"}</small>
            </span>
            {canManage && vertical.id !== leadId ? (
              <WorkspaceForm
                action={projectTeamAction}
                label={`Remove ${vertical.name}`}
                className="inline-workspace-form"
              >
                <input type="hidden" name="projectId" value={projectId} />
                <input type="hidden" name="teamId" value={vertical.id} />
                <input type="hidden" name="operation" value="remove" />
              </WorkspaceForm>
            ) : null}
          </li>
        ))}
      </ul>
      {!verticals.length ? (
        <p className="relationship-empty">No lead vertical is recorded for this legacy project.</p>
      ) : null}
      {canManage && available.length ? (
        <WorkspaceForm action={projectTeamAction} label="Add collaborating vertical">
          <input type="hidden" name="projectId" value={projectId} />
          <input type="hidden" name="operation" value="add" />
          <label>
            Collaborating vertical
            <select name="teamId" required>
              {available.map((vertical) => (
                <option key={vertical.id} value={vertical.id}>
                  {vertical.name}
                </option>
              ))}
            </select>
          </label>
        </WorkspaceForm>
      ) : null}
      <p className="report-note">
        Participation does not grant project access. A vertical with dependent tasks cannot be
        removed. Change the lead using Edit project.
      </p>
    </div>
  );
}
export function ProjectMemberForm({ projectId, people }: { projectId: string; people: Choice[] }) {
  return (
    <FormDialog
      title="Project access"
      trigger="Manage project access"
      description="Set an explicit project role. Only project leads and contributors can be assigned tasks. Removing access or changing to Viewer clears assignments."
    >
      <WorkspaceForm action={projectMemberAction} label="Save access">
        <input type="hidden" name="projectId" value={projectId} />
        <label>
          Member
          <select name="memberId" required>
            {people.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Role
          <select name="role" defaultValue="viewer">
            {["lead", "contributor", "viewer", "none"].map((value) => (
              <option key={value} value={value}>
                {value === "none" ? "Remove access" : label(value)}
              </option>
            ))}
          </select>
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function EventForm({
  teams,
  record,
}: { teams: Choice[]; record?: typeof workspaceEvent.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit event" : "New event"}
      trigger={record ? "Edit event" : "New event"}
      description="Schedule an event. Dates and times are entered in UTC."
      primary={!record}
    >
      <WorkspaceForm action={saveEventAction} label={record ? "Save event" : "Create event"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <TeamChoice teams={teams} value={record?.teamId} locked={Boolean(record)} />
        <label>
          Title
          <input name="title" defaultValue={record?.title} maxLength={160} required />
        </label>
        <label>
          Starts (UTC)
          <input
            name="startsAt"
            type="datetime-local"
            required
            defaultValue={record ? inputInstant(record.startsAt) : undefined}
          />
        </label>
        <label>
          Ends (UTC)
          <input
            name="endsAt"
            type="datetime-local"
            required
            defaultValue={record ? inputInstant(record.endsAt) : undefined}
          />
        </label>
        <label>
          Location
          <input name="location" defaultValue={record?.location} maxLength={500} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            defaultValue={record?.description}
            maxLength={12000}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function MeetingForm({
  teams,
  record,
}: { teams: Choice[]; record?: typeof workspaceMeeting.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit meeting" : "New meeting"}
      trigger={record ? "Edit meeting" : "New meeting"}
      description="Record the meeting time and notes. Time is entered in UTC."
      primary={!record}
    >
      <WorkspaceForm action={saveMeetingAction} label={record ? "Save meeting" : "Create meeting"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <TeamChoice teams={teams} value={record?.teamId} locked={Boolean(record)} />
        <label>
          Title
          <input name="title" required maxLength={160} defaultValue={record?.title} />
        </label>
        <label>
          Date and time (UTC)
          <input
            name="heldAt"
            type="datetime-local"
            required
            defaultValue={record ? inputInstant(record.heldAt) : undefined}
          />
        </label>
        <label>
          Notes
          <textarea name="notes" rows={7} maxLength={12000} defaultValue={record?.notes} />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function DecisionForm({
  meetingId,
  record,
}: { meetingId: string; record?: typeof workspaceDecision.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit decision" : "New decision"}
      trigger={record ? "Edit decision" : "Add decision"}
      description="Record a decision and the reasoning behind it."
    >
      <WorkspaceForm
        action={saveDecisionAction}
        label={record ? "Save decision" : "Record decision"}
      >
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <input type="hidden" name="meetingId" value={meetingId} />
        <label>
          Decision
          <input name="title" required maxLength={160} defaultValue={record?.title} />
        </label>
        <label>
          Rationale
          <textarea name="rationale" rows={4} maxLength={12000} defaultValue={record?.rationale} />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function DocumentForm({
  teams,
  record,
}: { teams: Choice[]; record?: typeof workspaceDocument.$inferSelect }) {
  return (
    <FormDialog
      title={record ? "Edit document" : "New document"}
      trigger={record ? "Edit document" : "New document"}
      description="Link a document, proposal or resource for your vertical."
      primary={!record}
    >
      <WorkspaceForm action={saveDocumentAction} label={record ? "Save document" : "Add document"}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        <TeamChoice teams={teams} value={record?.teamId} locked={Boolean(record)} />
        <label>
          Title
          <input name="title" required maxLength={160} defaultValue={record?.title} />
        </label>
        <label>
          Document URL
          <input
            name="url"
            type="url"
            required
            maxLength={2000}
            placeholder="https://"
            defaultValue={record?.url}
          />
        </label>
        <label>
          Type
          <select name="kind" defaultValue={record?.kind ?? "other"}>
            {["spec", "brief", "deck", "proposal", "guide", "other"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            maxLength={12000}
            defaultValue={record?.description}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}
export function ArchiveWorkspace({
  id,
  kind,
}: { id: string; kind: "project" | "task" | "event" | "meeting" | "decision" | "document" }) {
  return (
    <details className="archive-control">
      <summary>Archive {kind}</summary>
      <p>This record leaves active views. Its stored history is retained.</p>
      <WorkspaceForm action={archiveWorkspaceAction} label={`Archive ${kind}`}>
        <input type="hidden" name="id" value={id} />
        <input type="hidden" name="kind" value={kind} />
        <label className="archive-confirm">
          <input type="checkbox" required /> Confirm archival
        </label>
      </WorkspaceForm>
    </details>
  );
}

export function ApproveTask({ id }: { id: string }) {
  return (
    <WorkspaceForm action={approveTaskAction} label="Approve" className="inline-workspace-form">
      <input type="hidden" name="id" value={id} />
    </WorkspaceForm>
  );
}
