import type { workspaceDecision, workspaceMeeting } from "@/db/schema";
import { inputInstant, label } from "@/lib/workspace/presentation";
import {
  attendanceAction,
  meetingContextAction,
  publishTaskAction,
  saveBoardMeetingAction,
  taskReviewAction,
} from "../meeting-actions";
import { saveDecisionAction, saveTaskAction } from "../workspace-actions";
import { FormDialog } from "./form-dialog";
import { WorkspaceForm } from "./workspace-form";

type Choice = { id: string; name: string };
const attendance = ["present", "remote", "excused", "absent"] as const;

export function BoardMeetingForm({
  record,
  defaultMinutesUrl,
}: {
  record?: typeof workspaceMeeting.$inferSelect;
  defaultMinutesUrl?: string | null;
}) {
  return (
    <FormDialog
      title={record ? "Edit board meeting" : "New board meeting"}
      trigger={record ? "Edit meeting" : "New board meeting"}
      description="Board meetings are restricted to leadership and Operations. Time is entered in UTC."
      primary={!record}
    >
      <WorkspaceForm
        action={saveBoardMeetingAction}
        label={record ? "Save meeting" : "Create board meeting"}
      >
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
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
          Status
          <select name="status" defaultValue={record?.status ?? "scheduled"}>
            {["scheduled", "held", "cancelled"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Agenda
          <textarea name="agenda" rows={4} maxLength={12000} defaultValue={record?.agenda} />
        </label>
        <label>
          Notes or summary
          <textarea name="notes" rows={4} maxLength={12000} defaultValue={record?.notes} />
        </label>
        <label>
          Running minutes document
          <input
            name="minutesUrl"
            type="url"
            maxLength={2000}
            placeholder="https://"
            defaultValue={record ? (record.minutesUrl ?? "") : (defaultMinutesUrl ?? "")}
          />
        </label>
        <label>
          Section or bookmark link for this meeting
          <input
            name="minutesSectionUrl"
            type="url"
            maxLength={2000}
            placeholder="https://"
            defaultValue={record?.minutesSectionUrl ?? ""}
          />
        </label>
        <p className="report-note">
          Only the links are stored. The existing minutes document is not opened, copied,
          synchronized or imported.
        </p>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function MeetingDecisionForm({
  meetingId,
  record,
  supersedes,
  teams,
  projects,
}: {
  meetingId: string;
  record?: typeof workspaceDecision.$inferSelect;
  supersedes?: Choice;
  teams: Choice[];
  projects: Choice[];
}) {
  const title = record ? "Correct decision" : supersedes ? "Replace decision" : "Record decision";
  return (
    <FormDialog
      title={title}
      trigger={record ? "Correct decision" : supersedes ? "Replace decision" : "Record decision"}
      triggerLabel={
        record
          ? `Correct decision ${record.title}`
          : supersedes
            ? `Replace decision ${supersedes.name}`
            : undefined
      }
      description={
        supersedes
          ? `Record the new direction. “${supersedes.name}” is kept unchanged and marked as replaced.`
          : record
            ? "Fix the wording of this record. Use “Replace decision” when the board changes direction."
            : "Record what was decided and why. Decisions share this meeting’s confidentiality."
      }
    >
      <WorkspaceForm action={saveDecisionAction} label={record ? "Save correction" : title}>
        {record ? <input type="hidden" name="id" value={record.id} /> : null}
        {supersedes ? (
          <input type="hidden" name="supersedesDecisionId" value={supersedes.id} />
        ) : null}
        <input type="hidden" name="meetingId" value={meetingId} />
        <label>
          Decision
          <input name="title" required maxLength={160} defaultValue={record?.title} />
        </label>
        <label>
          {record ? "New decision date (optional)" : "Decision date (optional)"}
          <input name="decidedOn" type="date" />
        </label>
        {record?.decidedOn ? (
          <label className="archive-confirm">
            <input type="checkbox" name="clearDecisionDate" /> Clear the recorded decision date
          </label>
        ) : null}
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            maxLength={12000}
            defaultValue={record?.description}
          />
        </label>
        <label>
          Rationale
          <textarea
            name="rationale"
            required={!record}
            rows={3}
            maxLength={12000}
            defaultValue={record?.rationale}
          />
        </label>
        <label>
          Responsible vertical
          <select name={record ? "teamChange" : "teamId"} defaultValue="">
            <option value="">{record ? "Keep current vertical" : "None"}</option>
            {record?.teamId ? <option value="clear">Remove vertical</option> : null}
            {teams.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Related project
          <select name={record ? "projectChange" : "projectId"} defaultValue="">
            <option value="">{record ? "Keep current project" : "None"}</option>
            {record?.projectId ? <option value="clear">Remove project</option> : null}
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function AttendanceForm({ meetingId, members }: { meetingId: string; members: Choice[] }) {
  return (
    <FormDialog
      title="Record attendance"
      trigger="Record attendance"
      description="Attendance is recorded for reference only. It does not grant access to this meeting."
    >
      <WorkspaceForm action={attendanceAction} label="Save attendance">
        <input type="hidden" name="meetingId" value={meetingId} />
        <label>
          Member
          <select name="memberId" required>
            {members.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Attendance
          <select name="status" defaultValue="present">
            {attendance.map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function AttendeeControls({
  meetingId,
  memberId,
  name,
  status,
}: { meetingId: string; memberId: string; name: string; status: string }) {
  return (
    <div className="meeting-row-controls">
      <WorkspaceForm
        action={attendanceAction}
        label="Save"
        submitLabel={`Save attendance for ${name}`}
        className="inline-workspace-form"
      >
        <input type="hidden" name="meetingId" value={meetingId} />
        <input type="hidden" name="memberId" value={memberId} />
        <label className="sr-only" htmlFor={`attendance-${memberId}`}>
          Attendance for {name}
        </label>
        <select id={`attendance-${memberId}`} name="status" defaultValue={status}>
          {attendance.map((value) => (
            <option key={value} value={value}>
              {label(value)}
            </option>
          ))}
        </select>
      </WorkspaceForm>
      <WorkspaceForm
        action={attendanceAction}
        label="Remove"
        submitLabel={`Remove ${name}`}
        className="inline-workspace-form"
      >
        <input type="hidden" name="meetingId" value={meetingId} />
        <input type="hidden" name="memberId" value={memberId} />
        <input type="hidden" name="status" value="remove" />
      </WorkspaceForm>
    </div>
  );
}

export function BoardActionItemForm({
  meetingId,
  teams,
  projects,
  assignees,
}: {
  meetingId: string;
  teams: Choice[];
  projects: Choice[];
  assignees: Choice[];
}) {
  return (
    <FormDialog
      title="New action item"
      trigger="New action item"
      description="Creates one canonical task. It stays restricted to board members until you publish it."
    >
      <WorkspaceForm action={saveTaskAction} label="Create action item">
        <input type="hidden" name="meetingId" value={meetingId} />
        <label>
          Title
          <input name="title" required maxLength={160} />
        </label>
        <label>
          Responsible vertical
          <select name="teamId" required defaultValue={teams[0]?.id}>
            {teams.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Project
          <select name="projectId" defaultValue="">
            <option value="">No project (vertical task)</option>
            {projects.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Assignee
          <select name="assigneeId" defaultValue="">
            <option value="">Unassigned</option>
            {assignees.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Priority
          <select name="priority" defaultValue="medium">
            {["low", "medium", "high"].map((value) => (
              <option key={value} value={value}>
                {label(value)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Due date
          <input type="date" name="dueDate" />
        </label>
        <input type="hidden" name="status" value="todo" />
        <label>
          Description
          <textarea name="description" rows={3} maxLength={12000} />
        </label>
        <p className="report-note">
          A project task needs a participating vertical and a project lead or contributor. A
          vertical task needs a member of that vertical. While restricted, only board members can be
          assigned. Existing task permissions still apply.
        </p>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function PublishTaskForm({
  task,
}: {
  task: {
    id: string;
    updatedAt: Date;
    teamId: string;
    projectId: string | null;
    assigneeId: string | null;
    title: string;
    teamName: string;
    projectName: string | null;
    assigneeName: string | null;
    status: string;
    priority: string;
    dueDate: string | null;
  };
}) {
  return (
    <FormDialog
      title="Publish action item"
      trigger="Publish"
      triggerLabel={`Publish ${task.title}`}
      description="Publishing shows this task to its normal project or vertical audience. It cannot be undone."
    >
      <WorkspaceForm action={publishTaskAction} label="Publish action item">
        <input type="hidden" name="taskId" value={task.id} />
        <input type="hidden" name="expectedUpdatedAt" value={task.updatedAt.toISOString()} />
        <input type="hidden" name="teamId" value={task.teamId} />
        <input type="hidden" name="projectId" value={task.projectId ?? ""} />
        <input type="hidden" name="assigneeId" value={task.assigneeId ?? ""} />
        <div className="publish-scope">
          <h3>Becomes visible to the task audience</h3>
          <dl>
            <div>
              <dt>Vertical</dt>
              <dd>{task.teamName}</dd>
            </div>
            <div>
              <dt>Project</dt>
              <dd>{task.projectName ?? "None"}</dd>
            </div>
            <div>
              <dt>Assignee</dt>
              <dd>{task.assigneeName ?? "Unassigned"}</dd>
            </div>
            <div>
              <dt>Status</dt>
              <dd>
                {label(task.status)} · {label(task.priority)} priority ·{" "}
                {task.dueDate ? `due ${task.dueDate}` : "no due date"}
              </dd>
            </div>
          </dl>
          <h3>Stays restricted</h3>
          <p>
            The source meeting and its title, agenda, notes, attendees, decisions and other action
            items.
          </p>
        </div>
        <label>
          Published title
          <input name="title" required maxLength={160} />
        </label>
        <label>
          Published description
          <textarea name="description" rows={4} maxLength={12000} />
        </label>
        <label className="archive-confirm">
          <input type="checkbox" name="confirm" required /> I reviewed the public text and confirm
          this task audience
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function TaskReviewControl({
  meetingId,
  taskId,
  operation,
  title,
}: {
  meetingId: string;
  taskId: string;
  operation: "add" | "remove";
  title: string;
}) {
  return (
    <WorkspaceForm
      action={taskReviewAction}
      label={operation === "add" ? "Review" : "Remove review"}
      submitLabel={operation === "add" ? `Review ${title}` : `Remove review of ${title}`}
      className="inline-workspace-form"
    >
      <input type="hidden" name="meetingId" value={meetingId} />
      <input type="hidden" name="taskId" value={taskId} />
      <input type="hidden" name="operation" value={operation} />
    </WorkspaceForm>
  );
}

export function MeetingContextForm({
  meetingId,
  kind,
  choices,
}: {
  meetingId: string;
  kind: "team" | "project";
  choices: Choice[];
}) {
  const noun = kind === "team" ? "vertical" : "project";
  return (
    <WorkspaceForm action={meetingContextAction} label={`Add ${noun}`} tone="secondary">
      <input type="hidden" name="meetingId" value={meetingId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="operation" value="add" />
      <label>
        Discussed {noun}
        <select name="targetId" required>
          {choices.map((item) => (
            <option key={item.id} value={item.id}>
              {item.name}
            </option>
          ))}
        </select>
      </label>
    </WorkspaceForm>
  );
}

export function RemoveMeetingContext({
  meetingId,
  kind,
  target,
}: {
  meetingId: string;
  kind: "team" | "project";
  target: Choice;
}) {
  return (
    <WorkspaceForm
      action={meetingContextAction}
      label={`Remove ${target.name}`}
      className="inline-workspace-form"
    >
      <input type="hidden" name="meetingId" value={meetingId} />
      <input type="hidden" name="kind" value={kind} />
      <input type="hidden" name="targetId" value={target.id} />
      <input type="hidden" name="operation" value="remove" />
    </WorkspaceForm>
  );
}
