import { Badge } from "@/app/components/ui";
import {
  ArchiveWorkspace,
  DecisionForm,
  MeetingForm,
  TaskForm,
} from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label, timestamp } from "@/lib/workspace/presentation";
import { getContent, listDecisions, listProjects, listTasks } from "@/lib/workspace/service";
import Link from "next/link";
export default async function MeetingPage({ params }: { params: Promise<{ meetingId: string }> }) {
  const p = await requirePagePrincipal();
  const { meetingId } = await params;
  const detail = await recordOr404(() => getContent(p.memberId, "meeting", meetingId));
  if (detail.kind !== "meeting") return null;
  const { record, canEdit, teamName, ownerName } = detail;
  const [allDecisions, allTasks, allProjects] = await Promise.all([
    listDecisions(p.memberId),
    listTasks(p.memberId),
    listProjects(p.memberId),
  ]);
  const decisions = allDecisions.filter((item) => item.record.meetingId === record.id);
  const tasks = allTasks.filter((task) => task.meetingId === record.id);
  const projects = allProjects.filter((project) => project.canEditTasks);
  return (
    <WorkspaceRecord
      title={record.title}
      description={timestamp(record.heldAt)}
      backHref="/meetings"
      backLabel="Meetings & Decisions"
      action={canEdit ? <MeetingForm teams={[]} record={record} /> : undefined}
      properties={[
        { label: "Team", value: teamName },
        { label: "Owner", value: ownerName ?? "Unavailable" },
        { label: "Date", value: timestamp(record.heldAt) },
        { label: "Updated", value: date(record.updatedAt) },
        { label: "Decisions", value: decisions.length },
      ]}
    >
      <RecordSection title="Notes">
        <p className="record-body">{record.notes || "No meeting notes recorded yet."}</p>
      </RecordSection>
      <RecordSection
        title="Decisions"
        action={canEdit ? <DecisionForm meetingId={record.id} /> : undefined}
      >
        {decisions.length ? (
          <ul className="relationship-records">
            {decisions.map(({ record: decision }) => (
              <li className="meeting-decision" id={`decision-${decision.id}`} key={decision.id}>
                <div>
                  <strong>{decision.title}</strong>
                  <p className="record-body">{decision.rationale || "No rationale recorded."}</p>
                </div>
                {canEdit ? (
                  <div className="task-controls">
                    <DecisionForm meetingId={record.id} record={decision} />
                    <ArchiveWorkspace id={decision.id} kind="decision" />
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
          canEdit && projects.length ? (
            <TaskForm projects={projects} meetingId={record.id} />
          ) : undefined
        }
      >
        {tasks.length ? (
          <ul className="relationship-records">
            {tasks.map((task) => (
              <li key={task.id}>
                <Link
                  className="relationship-followup"
                  href={`/projects/${task.projectId}#task-${task.id}`}
                >
                  <span>
                    <strong>{task.title}</strong>
                    <small>
                      {task.projectName} · {task.assigneeName ?? "Unassigned"} ·{" "}
                      {date(task.dueDate)}
                    </small>
                  </span>
                  <Badge>{label(task.status)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No action items available in your project scope.</p>
        )}
      </RecordSection>
      {canEdit ? (
        <RecordSection title="Record management">
          <ArchiveWorkspace id={record.id} kind="meeting" />
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
