import { Badge, DueDate, PageHeader, SectionTabs } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { ApproveTask, TaskForm, TaskStatus } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listPipeline } from "@/lib/crm/service";
import { listAssignedTasks } from "@/lib/tasks/service";
import { label, taskHref } from "@/lib/workspace/presentation";
import { listProjects, listTasks } from "@/lib/workspace/service";
import { CheckCircledIcon, ClockIcon } from "@radix-ui/react-icons";
export default async function WorkPage({
  searchParams,
}: { searchParams: Promise<{ view?: string }> }) {
  const p = await requirePagePrincipal();
  const [allTasks, assigned, projects, crm] = await Promise.all([
    listTasks(p.memberId),
    // Project and vertical-only tasks share one read scope; confidential provenance is redacted.
    listAssignedTasks(p.memberId),
    listProjects(p.memberId),
    authorizeCrm(p.memberId, "read"),
  ]);
  const followups = crm
    ? (await listPipeline(p.memberId, { ownerId: p.memberId })).filter(
        (record) => record.nextFollowUp && !["closed", "dormant"].includes(record.stage),
      )
    : [];
  const requested = (await searchParams).view;
  const tasks = assigned;
  const canReview = projects.some((project) => project.canEdit);
  const approvals = allTasks.filter(
    (task) =>
      task.status === "in_review" &&
      projects.some((project) => project.id === task.projectId && project.canEdit),
  );
  const approvalView = canReview && requested === "approvals";
  const followupView = crm && requested === "followups";
  const createProjects = projects.filter((record) => record.canEditTasks && record.role);
  const overdueCount = tasks.filter(
    (task) =>
      task.status !== "done" &&
      task.dueDate &&
      task.dueDate < new Date().toISOString().slice(0, 10),
  ).length;
  const inProgressCount = tasks.filter((task) => task.status === "in_progress").length;
  const doneCount = tasks.filter((task) => task.status === "done").length;
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="My Work"
          description="Your assigned work, deadlines and follow-ups."
          action={
            createProjects.length ? (
              <TaskForm projects={createProjects} assigneeId={p.memberId} />
            ) : undefined
          }
        />
        {tasks.length > 0 && !followupView && !approvalView ? (
          <div className="work-focus" data-urgency={overdueCount ? "overdue" : "normal"}>
            <span className="work-focus-icon" aria-hidden="true">
              {overdueCount ? <ClockIcon /> : <CheckCircledIcon />}
            </span>
            <p>
              <strong>
                {overdueCount
                  ? `${overdueCount} overdue ${overdueCount === 1 ? "task" : "tasks"} to follow up`
                  : `${tasks.length} ${tasks.length === 1 ? "task" : "tasks"} assigned to you`}
              </strong>
              <span>
                {inProgressCount} in progress <span aria-hidden="true">·</span> {doneCount} done
              </span>
            </p>
          </div>
        ) : null}
        <SectionTabs
          label="My work views"
          tabs={[
            {
              label: "Tasks",
              href: "/work",
              active: !followupView && !approvalView,
              count: tasks.length,
            },
            ...(crm
              ? [
                  {
                    label: "Follow-ups",
                    href: "/work?view=followups",
                    active: followupView,
                    count: followups.length,
                  },
                ]
              : []),
            ...(canReview
              ? [
                  {
                    label: "Approvals",
                    href: "/work?view=approvals",
                    active: approvalView,
                    count: approvals.length,
                  },
                ]
              : []),
          ]}
        />
        {approvalView ? (
          <WorkspaceDirectory
            label="Approvals"
            columns={["Task", "Project", "Assignee", "Actions"]}
            rows={approvals.map((task) => ({
              id: task.id,
              href: `/projects/${task.projectId}#task-${task.id}`,
              search: `${task.title} ${task.projectName}`,
              cells: [
                task.title,
                task.projectName,
                task.assigneeName ?? "Unassigned",
                <div className="row-controls" key="approve">
                  <ApproveTask id={task.id} />
                </div>,
              ],
              sort: [task.title, task.projectName, task.assigneeName ?? "", ""],
            }))}
          />
        ) : followupView && crm ? (
          <WorkspaceDirectory
            label="Follow-ups"
            defaultSort="3"
            columns={["Opportunity", "Organization", "Stage", "Due date"]}
            rows={followups.map((record) => ({
              id: record.id,
              href: `/crm/opportunities/${record.id}`,
              search: `${record.title} ${record.organizationName}`,
              cells: [
                record.title,
                record.organizationName,
                <Badge key="stage">{label(record.stage)}</Badge>,
                <DueDate key="date" value={record.nextFollowUp} />,
              ],
              sort: [
                record.title,
                record.organizationName,
                record.stage,
                record.nextFollowUp ?? "9999",
              ],
            }))}
          />
        ) : (
          <WorkspaceDirectory
            label="Tasks"
            defaultSort="2"
            columns={["Task", "Project or vertical", "Due date", "Priority", "Status", "Actions"]}
            filters={[
              {
                key: "status",
                label: "All statuses",
                options: ["todo", "in_progress", "in_review", "done"].map((value) => ({
                  value,
                  label: label(value),
                })),
              },
            ]}
            rows={tasks.map((task) => ({
              id: task.id,
              href: taskHref(task),
              search: `${task.title} ${task.projectName ?? ""} ${task.teamName}`,
              filters: { status: task.status },
              cells: [
                task.title,
                task.projectName ?? task.teamName,
                <DueDate key="date" value={task.dueDate} complete={task.status === "done"} />,
                <Badge key="priority">{label(task.priority)}</Badge>,
                <Badge key="status">{label(task.status)}</Badge>,
                task.canEdit ? (
                  <div className="row-controls" key="actions">
                    <TaskStatus id={task.id} status={task.status} />
                  </div>
                ) : (
                  <span className="muted" key="actions">
                    Read only
                  </span>
                ),
              ],
              sort: [
                task.title,
                task.projectName ?? task.teamName,
                task.dueDate ?? "9999",
                task.priority,
                task.status,
                "",
              ],
            }))}
          />
        )}
      </div>
    </main>
  );
}
