import { LiveMeeting } from "@/app/components/live-meeting";
import {
  AttendanceForm,
  AttendeeControls,
  BoardActionItemForm,
  BoardMeetingForm,
  MeetingContextForm,
  MeetingDecisionForm,
  PublishTaskForm,
  RemoveMeetingContext,
  TaskReviewControl,
} from "@/app/components/meeting-forms";
import { MoreActions } from "@/app/components/more-actions";
import { Badge, DueDate } from "@/app/components/ui";
import { ArchiveWorkspace, MeetingForm, TaskForm } from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { type TaskCategory, getMeetingWorkspace } from "@/lib/meetings/service";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label, taskHref, timestamp } from "@/lib/workspace/presentation";
import { ExternalLinkIcon, LockClosedIcon } from "@radix-ui/react-icons";
import Link from "next/link";

const categories: { key: TaskCategory; title: string }[] = [
  { key: "overdue", title: "Overdue" },
  { key: "blocked", title: "Blocked" },
  { key: "outstanding", title: "Outstanding" },
  { key: "completed", title: "Completed" },
];

function ExternalLink({ href, children }: { href: string | null; children: string }) {
  return href ? (
    <a className="meeting-external-link" href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ExternalLinkIcon aria-hidden="true" />
      <span className="sr-only"> (opens in a new tab)</span>
    </a>
  ) : (
    <span className="muted">Not linked</span>
  );
}

/** One agenda line, one item. List markers and numbers people type are not part of the item. */
const agendaItems = (agenda: string) =>
  agenda
    .split("\n")
    .map((line) => line.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

export default async function MeetingPage({
  params,
  searchParams,
}: {
  params: Promise<{ meetingId: string }>;
  searchParams?: Promise<{ live?: string | string[] }>;
}) {
  const p = await requirePagePrincipal();
  const { meetingId } = await params;
  const meeting = await recordOr404(() => getMeetingWorkspace(p.memberId, meetingId));
  const { record, canManage, isBoard, choices } = meeting;
  const editable = canManage && !record.archivedAt;
  const decisionChoices = choices
    ? {
        teams: choices.teams,
        projects: choices.projects.map(({ id, name }) => ({ id, name })),
      }
    : { teams: [], projects: [] };
  const runnable = editable && record.status !== "cancelled";
  if (runnable && (await searchParams)?.live === "1")
    return (
      <LiveMeeting
        meetingId={record.id}
        title={record.title}
        when={timestamp(record.heldAt)}
        isBoard={isBoard}
        agenda={agendaItems(record.agenda)}
        written={[
          ...meeting.decisions
            .filter((row) => !row.record.archivedAt)
            .map((row) => ({
              id: row.record.id,
              kind: "Decision" as const,
              text: row.record.title,
            })),
          ...meeting.actionItems.map((task) => ({
            id: task.id,
            kind: "Action" as const,
            text: task.title,
            who: task.assigneeName ?? "Unassigned",
          })),
          ...record.notes
            .split("\n")
            .filter((line) => line.trim())
            .map((line, index) => ({ id: `note-${index}`, kind: "Note" as const, text: line })),
        ]}
        projects={(choices?.projects ?? [])
          .filter((row) => row.canEditTasks)
          .map(({ id, name }) => ({ id, name }))}
        teams={isBoard ? (choices?.teams ?? []) : []}
        people={isBoard ? (choices?.boardAssignees ?? []) : []}
        canAddActions={isBoard ? meeting.canCreateTasks : true}
      />
    );
  const present = meeting.attendees.filter((row) => ["present", "remote"].includes(row.status));
  const attendeeIds = new Set(meeting.attendees.map((row) => row.memberId));
  const contextTeamIds = new Set(meeting.contextTeams.map((row) => row.id));
  const contextProjectIds = new Set(meeting.contextProjects.map((row) => row.id));
  return (
    <WorkspaceRecord
      title={record.title}
      description={`${timestamp(record.heldAt)} · ${isBoard ? "Board meeting" : `${meeting.teamName ?? "Vertical"} meeting`}`}
      backHref="/meetings"
      backLabel="Meetings & Decisions"
      action={
        editable ? (
          <div className="page-actions">
            {isBoard ? (
              <BoardMeetingForm record={record} />
            ) : (
              <MeetingForm teams={[]} record={record} />
            )}
            {runnable ? (
              <Link className="button button-primary" href={`/meetings/${record.id}?live=1`}>
                Run the meeting
              </Link>
            ) : null}
          </div>
        ) : undefined
      }
      management={
        editable ? (
          <ArchiveWorkspace kind="meeting" id={record.id} name={record.title} />
        ) : undefined
      }
      properties={[
        {
          label: "Type",
          value: isBoard ? (
            <Badge tone="accent">Board · Restricted</Badge>
          ) : (
            (meeting.teamName ?? "Vertical")
          ),
        },
        ...(record.status
          ? [{ label: "Status", value: <Badge>{label(record.status)}</Badge> }]
          : []),
        ...(record.archivedAt ? [{ label: "Archived", value: date(record.archivedAt) }] : []),
        { label: "Date", value: timestamp(record.heldAt) },
        { label: "Created by", value: meeting.ownerName ?? "Unavailable" },
        {
          label: "Attendance",
          value: meeting.attendees.length
            ? `${present.length} of ${meeting.attendees.length} attended`
            : "Not recorded",
        },
        {
          label: "Minutes",
          value: <ExternalLink href={record.minutesUrl}>Open minutes</ExternalLink>,
        },
        ...(record.minutesSectionUrl
          ? [
              {
                label: "Section",
                value: (
                  <ExternalLink href={record.minutesSectionUrl}>
                    This meeting’s section
                  </ExternalLink>
                ),
              },
            ]
          : []),
        { label: "Updated", value: date(record.updatedAt) },
      ]}
    >
      {isBoard ? (
        <p className="meeting-confidential">
          <LockClosedIcon aria-hidden="true" />
          Restricted to leadership and Operations. Attendance, project membership and task
          assignment do not grant access.
        </p>
      ) : null}
      <RecordSection title="Agenda">
        {agendaItems(record.agenda).length > 1 ? (
          <ol className="agenda-list">
            {agendaItems(record.agenda).map((item, index) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: Agenda lines are positions.
              <li key={index}>{item}</li>
            ))}
          </ol>
        ) : (
          <p className="record-body">{record.agenda || "No agenda recorded."}</p>
        )}
      </RecordSection>

      <RecordSection
        title="Attendance"
        action={
          editable && choices?.members.some((row) => !attendeeIds.has(row.id)) ? (
            <AttendanceForm
              meetingId={record.id}
              members={choices.members.filter((row) => !attendeeIds.has(row.id))}
            />
          ) : undefined
        }
      >
        {meeting.attendees.length ? (
          <ul className="relationship-records">
            {meeting.attendees.map((attendee) => (
              <li className="meeting-row" key={attendee.memberId}>
                <span>
                  <strong>{attendee.name}</strong>
                  <small>
                    {label(attendee.status)}
                    {attendee.archived ? " · Former member" : ""}
                  </small>
                </span>
                {editable ? (
                  <AttendeeControls
                    meetingId={record.id}
                    memberId={attendee.memberId}
                    name={attendee.name}
                    status={attendee.status}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No attendance recorded.</p>
        )}
      </RecordSection>

      {isBoard ? (
        <RecordSection title="Previous action items">
          {meeting.reviewed.length ? (
            <>
              <h3 className="meeting-subheading">Reviewed in this meeting</h3>
              <ul className="relationship-records">
                {meeting.reviewed.map((task) => (
                  <li className="meeting-row" key={task.id}>
                    <span>
                      {task.archivedAt || task.projectArchivedAt ? (
                        <strong>{task.title}</strong>
                      ) : (
                        <Link href={taskHref(task)}>
                          <strong>{task.title}</strong>
                        </Link>
                      )}
                      <small>
                        From {task.originTitle ?? "another meeting"} ·{" "}
                        {task.assigneeName ?? "Unassigned"} · {label(task.statusAtReview)} at review
                        {task.archivedAt ? " · Archived task" : ""}
                        {task.projectArchivedAt ? " · Archived project" : ""}
                        {task.status !== task.statusAtReview ? `, now ${label(task.status)}` : ""}
                      </small>
                    </span>
                    {editable ? (
                      <TaskReviewControl
                        meetingId={record.id}
                        taskId={task.id}
                        operation="remove"
                        title={task.title}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            </>
          ) : null}
          {categories.map(({ key, title }) => {
            const rows = meeting.candidates.filter((task) => task.category === key);
            return rows.length ? (
              <div key={key}>
                <h3 className="meeting-subheading">
                  {title} <span className="tab-count">{rows.length}</span>
                </h3>
                <ul className="relationship-records">
                  {rows.map((task) => (
                    <li className="meeting-row" key={task.id}>
                      <span>
                        <Link href={taskHref(task)}>
                          <strong>{task.title}</strong>
                        </Link>
                        <small>
                          From {task.originTitle ?? "an earlier review"} ·{" "}
                          {task.assigneeName ?? "Unassigned"} · {label(task.status)}
                        </small>
                      </span>
                      <span className="meeting-row-controls">
                        <DueDate value={task.dueDate} complete={task.status === "done"} />
                        {editable ? (
                          <TaskReviewControl
                            meetingId={record.id}
                            taskId={task.id}
                            operation="add"
                            title={task.title}
                          />
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null;
          })}
          {!meeting.reviewed.length && !meeting.candidates.length ? (
            <p className="relationship-empty">No action items from earlier board meetings.</p>
          ) : (
            <p className="report-note">
              Reviewing records that the item was discussed. It does not copy the task or change its
              status.
            </p>
          )}
        </RecordSection>
      ) : null}

      <RecordSection
        title="Decisions"
        action={
          editable ? <MeetingDecisionForm meetingId={record.id} {...decisionChoices} /> : undefined
        }
      >
        {meeting.decisions.length ? (
          <ul className="relationship-records">
            {meeting.decisions.map((decision) => (
              <li
                className="meeting-decision"
                id={`decision-${decision.record.id}`}
                key={decision.record.id}
              >
                <div>
                  <strong>
                    {decision.record.title}{" "}
                    {decision.record.archivedAt ? <Badge>Archived</Badge> : null}
                    {decision.superseded ? <Badge tone="warning">Superseded</Badge> : null}
                  </strong>
                  <small>
                    {decision.decidedOn
                      ? `Decided ${date(decision.decidedOn)}`
                      : "Decision date unknown"}
                    {decision.responsibleTeamName ? ` · ${decision.responsibleTeamName}` : ""}
                    {decision.projectName ? ` · ${decision.projectName}` : ""}
                    {decision.projectRestricted ? " · Restricted project" : ""}
                  </small>
                  {decision.record.description ? (
                    <p className="record-body">{decision.record.description}</p>
                  ) : null}
                  <p className="record-body">
                    <span className="muted">Rationale: </span>
                    {decision.record.rationale || "Not recorded."}
                  </p>
                  {decision.record.supersedesDecisionId && decision.previousMeetingId ? (
                    <a
                      className="meeting-lineage"
                      href={`/meetings/${decision.previousMeetingId}#decision-${decision.record.supersedesDecisionId}`}
                    >
                      Supersedes an earlier decision
                    </a>
                  ) : null}
                  {decision.supersededById && decision.supersedingMeetingId ? (
                    <a
                      className="meeting-lineage"
                      href={`/meetings/${decision.supersedingMeetingId}#decision-${decision.supersededById}`}
                    >
                      Superseded by a later decision
                    </a>
                  ) : null}
                </div>
                {editable && !decision.record.archivedAt ? (
                  <div className="task-controls">
                    <MeetingDecisionForm
                      meetingId={record.id}
                      record={decision.record}
                      {...decisionChoices}
                    />
                    <MoreActions label={`More actions for ${decision.record.title}`}>
                      {!decision.superseded ? (
                        <MeetingDecisionForm
                          meetingId={record.id}
                          supersedes={{ id: decision.record.id, name: decision.record.title }}
                          {...decisionChoices}
                        />
                      ) : null}
                      <ArchiveWorkspace
                        id={decision.record.id}
                        kind="decision"
                        name={decision.record.title}
                      />
                    </MoreActions>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No decisions recorded yet.</p>
        )}
      </RecordSection>

      <RecordSection
        title="Action items"
        action={
          editable && choices ? (
            isBoard ? (
              meeting.canCreateTasks ? (
                <BoardActionItemForm
                  meetingId={record.id}
                  teams={choices.teams}
                  projects={choices.projects.filter((row) => row.canEditTasks)}
                  assignees={choices.boardAssignees}
                />
              ) : null
            ) : choices.projects.some((row) => row.canEditTasks) ? (
              <TaskForm
                projects={choices.projects.filter((row) => row.canEditTasks)}
                meetingId={record.id}
              />
            ) : undefined
          ) : undefined
        }
      >
        {meeting.actionItems.length ? (
          <ul className="relationship-records">
            {meeting.actionItems.map((task) => (
              <li className="meeting-row" key={task.id}>
                <span>
                  <Link href={taskHref(task)}>
                    <strong>{task.title}</strong>
                  </Link>
                  <small>
                    {task.teamName}
                    {task.projectName ? ` · ${task.projectName}` : ""} ·{" "}
                    {task.assigneeName ?? "Unassigned"} · {label(task.priority)} priority
                  </small>
                </span>
                <span className="meeting-row-controls">
                  <DueDate value={task.dueDate} complete={task.status === "done"} />
                  <Badge>{label(task.status)}</Badge>
                  {task.boardVisibility === "restricted" ? (
                    <Badge tone="warning">Restricted</Badge>
                  ) : task.boardVisibility === "published" ? (
                    <Badge tone="info">Published</Badge>
                  ) : null}
                  {task.assignmentNeedsReview ? (
                    <Badge tone="warning">Reassignment needed</Badge>
                  ) : null}
                  {editable &&
                  meeting.canPublishTasks &&
                  task.canEdit &&
                  task.boardVisibility === "restricted" ? (
                    <PublishTaskForm task={task} />
                  ) : null}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No action items available in your access scope.</p>
        )}
        {meeting.archivedPublicationUnavailable ? (
          <p className="report-note">
            Restricted items from this archived board meeting cannot be published.
          </p>
        ) : null}
        {isBoard ? (
          <p className="report-note">
            Restricted items are visible only to board members. Publishing shows a task to its
            normal project or vertical audience without revealing this meeting.
          </p>
        ) : null}
      </RecordSection>

      <RecordSection title="Notes and summary">
        <p className="record-body">{record.notes || "No meeting notes recorded yet."}</p>
      </RecordSection>

      {isBoard ? (
        <RecordSection title="Discussed">
          <div className="meeting-context">
            <div>
              <h3 className="meeting-subheading">Verticals</h3>
              {meeting.contextTeams.length ? (
                <ul className="relationship-records">
                  {meeting.contextTeams.map((row) => (
                    <li className="meeting-row" key={row.id}>
                      <strong>{row.name}</strong>
                      {editable ? (
                        <RemoveMeetingContext meetingId={record.id} kind="team" target={row} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="relationship-empty">None recorded.</p>
              )}
              {editable && choices?.teams.some((row) => !contextTeamIds.has(row.id)) ? (
                <MeetingContextForm
                  meetingId={record.id}
                  kind="team"
                  choices={choices.teams.filter((row) => !contextTeamIds.has(row.id))}
                />
              ) : null}
            </div>
            <div>
              <h3 className="meeting-subheading">Projects</h3>
              {meeting.contextProjects.length ? (
                <ul className="relationship-records">
                  {meeting.contextProjects.map((row) => (
                    <li className="meeting-row" key={row.id}>
                      <Link href={`/projects/${row.id}`}>
                        <strong>{row.name}</strong>
                      </Link>
                      {editable ? (
                        <RemoveMeetingContext meetingId={record.id} kind="project" target={row} />
                      ) : null}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="relationship-empty">None recorded or visible to you.</p>
              )}
              {editable && choices?.projects.some((row) => !contextProjectIds.has(row.id)) ? (
                <MeetingContextForm
                  meetingId={record.id}
                  kind="project"
                  choices={choices.projects
                    .filter((row) => !contextProjectIds.has(row.id))
                    .map(({ id, name }) => ({ id, name }))}
                />
              ) : null}
            </div>
          </div>
          <p className="report-note">
            Discussion links grant no access to the vertical, the project or this meeting.
          </p>
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
