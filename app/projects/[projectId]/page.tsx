import { TaskTick } from "@/app/components/blocks";
import { MoreActions } from "@/app/components/more-actions";
import { ProjectExecutionSections } from "@/app/components/project-execution";
import { ProjectRelationships } from "@/app/components/project-relationships";
import { Avatar, Badge } from "@/app/components/ui";
import {
  ArchiveWorkspace,
  ProjectForm,
  ProjectMemberForm,
  ProjectVerticals,
  TaskForm,
  TaskStatus,
} from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label } from "@/lib/workspace/presentation";
import { getProjectRelationships } from "@/lib/workspace/project-crm";
import { getProjectExecution } from "@/lib/workspace/project-execution";
import { getProject } from "@/lib/workspace/service";
export default async function ProjectPage({ params }: { params: Promise<{ projectId: string }> }) {
  const p = await requirePagePrincipal();
  const { projectId } = await params;
  const { record, people, tasks, canEdit, canEditTasks, candidates, verticals, verticalChoices } =
    await recordOr404(() => getProject(p.memberId, projectId));
  const [relationships, execution] = await Promise.all([
    recordOr404(() => getProjectRelationships(p.memberId, projectId)),
    recordOr404(() => getProjectExecution(p.memberId, projectId)),
  ]);
  const assignees = people.filter(
    (person) => person.role === "lead" || person.role === "contributor",
  );
  const taskVerticals = [...verticals].sort(
    (a, b) => Number(b.id === record.teamId) - Number(a.id === record.teamId),
  );
  const choices = [{ id: record.id, name: record.name }];
  const available = [
    ...new Map([...candidates, ...people].map((person) => [person.id, person])).values(),
  ];
  return (
    <WorkspaceRecord
      title={record.name}
      description={record.description || "Project work, ownership and progress."}
      backHref="/projects"
      backLabel="Projects"
      action={canEdit ? <ProjectForm teams={verticalChoices} record={record} /> : undefined}
      management={
        canEdit ? <ArchiveWorkspace kind="project" id={record.id} name={record.name} /> : undefined
      }
      properties={[
        {
          label: "Status",
          value: <Badge>{record.archivedAt ? "Archived" : label(record.status)}</Badge>,
        },
        {
          label: "Lead vertical",
          value:
            verticals.find((vertical) => vertical.id === record.teamId)?.name ??
            "Unassigned legacy ownership",
        },
        { label: "Type", value: label(record.type) },
        { label: "Due date", value: date(record.dueDate) },
        { label: "Members", value: people.length },
        {
          label: "Task completion",
          value: tasks.length
            ? `${tasks.filter((task) => task.status === "done").length} of ${tasks.length} done`
            : "No tasks",
        },
      ]}
    >
      <ProjectExecutionSections projectId={projectId} data={execution} />
      <RecordSection title="Participating verticals">
        <ProjectVerticals
          projectId={projectId}
          leadId={record.teamId}
          verticals={verticals}
          choices={verticalChoices}
          canManage={canEdit}
        />
      </RecordSection>
      <ProjectRelationships projectId={projectId} data={relationships} />
      <RecordSection
        title="Tasks"
        action={
          canEditTasks && verticals.length ? (
            <TaskForm projects={choices} people={assignees} verticals={taskVerticals} />
          ) : undefined
        }
      >
        {tasks.length ? (
          <ul className="relationship-records project-tasks">
            {tasks.map((task) => (
              <li id={`task-${task.id}`} key={task.id} tabIndex={-1}>
                <TaskTick status={task.status} />
                <div className="task-copy">
                  <strong>{task.title}</strong>
                  <small>
                    {task.teamName} · {task.assigneeName ?? "Unassigned"} · {label(task.priority)}{" "}
                    priority · {date(task.dueDate)}
                  </small>
                  {task.description ? <p className="record-body">{task.description}</p> : null}
                </div>
                {task.status === "done" || task.status === "todo" ? null : (
                  <Badge>{label(task.status)}</Badge>
                )}
                {canEditTasks ? (
                  <div className="task-controls">
                    <TaskStatus id={task.id} status={task.status} />
                    <MoreActions label={`More actions for ${task.title}`}>
                      <TaskForm
                        record={task}
                        projects={choices}
                        people={assignees}
                        verticals={taskVerticals}
                      />
                      <ArchiveWorkspace kind="task" id={task.id} name={task.title} />
                    </MoreActions>
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">
            No tasks yet.
            {canEditTasks
              ? " Add a task to begin tracking work."
              : " Project tasks will appear here."}
          </p>
        )}
      </RecordSection>
      <RecordSection
        title="Project members"
        action={
          canEdit && available.length ? (
            <ProjectMemberForm projectId={projectId} people={available} />
          ) : undefined
        }
      >
        <ul className="relationship-records">
          {people.map((person) => (
            <li className="relationship-contact" key={person.id}>
              <Avatar name={person.name} />
              <span className="relationship-contact-copy">
                <strong>{person.name}</strong>
                <small>{label(person.role)}</small>
              </span>
            </li>
          ))}
        </ul>
        {people.length === 0 ? (
          <p className="relationship-empty">No explicit project memberships.</p>
        ) : null}
      </RecordSection>
    </WorkspaceRecord>
  );
}
