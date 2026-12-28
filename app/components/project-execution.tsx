import { projectExecutionAction } from "@/app/project-execution-actions";
import { outcomeCategory } from "@/db/schema";
import { date, label, timestamp } from "@/lib/workspace/presentation";
import type { ProjectExecution } from "@/lib/workspace/project-execution";
import type { ProjectExecutionCommand } from "@/lib/workspace/project-execution-validation";
import type { ReactNode } from "react";
import { BlockChain, TaskTick } from "./blocks";
import { FormDialog } from "./form-dialog";
import { MoreActions } from "./more-actions";
import { Badge } from "./ui";
import { WorkspaceForm } from "./workspace-form";
import { RecordSection } from "./workspace-record";

type Milestone = ProjectExecution["milestones"][number];
type Update = ProjectExecution["updates"][number];
type Outcome = ProjectExecution["outcomes"][number];
type TaskChoice = ProjectExecution["taskChoices"][number];

function ExecutionForm({
  projectId,
  operation,
  record,
  label,
  children,
}: {
  projectId: string;
  operation: ProjectExecutionCommand["operation"];
  record?: { id: string; updatedAt: Date };
  label: string;
  children?: ReactNode;
}) {
  return (
    <WorkspaceForm action={projectExecutionAction} label={label}>
      <input type="hidden" name="operation" value={operation} />
      <input type="hidden" name="projectId" value={projectId} />
      {record ? (
        <>
          <input type="hidden" name="id" value={record.id} />
          <input type="hidden" name="expectedUpdatedAt" value={record.updatedAt.toISOString()} />
        </>
      ) : null}
      {children}
    </WorkspaceForm>
  );
}

function MilestoneForm({ projectId, record }: { projectId: string; record?: Milestone }) {
  const title = record ? "Edit milestone" : "New milestone";
  return (
    <FormDialog
      title={title}
      trigger={title}
      triggerLabel={record ? `Edit milestone ${record.title}` : undefined}
      description={record ? record.title : "Set a checkpoint the project can work toward."}
    >
      <ExecutionForm
        projectId={projectId}
        operation={record ? "edit_milestone" : "create_milestone"}
        record={record}
        label={record ? "Save milestone" : "Create milestone"}
      >
        <label>
          Title
          <input name="title" required maxLength={160} defaultValue={record?.title} />
        </label>
        <label>
          Description (optional)
          <textarea
            name="description"
            rows={3}
            maxLength={4000}
            defaultValue={record?.description ?? ""}
          />
        </label>
        <label>
          Target date (optional)
          <input name="targetDate" type="date" defaultValue={record?.targetDate ?? ""} />
        </label>
        {record ? (
          <label>
            Status
            <select name="status" defaultValue={record.status}>
              {record.statuses.map((status) => (
                <option value={status} key={status}>
                  {label(status)}
                </option>
              ))}
            </select>
          </label>
        ) : null}
      </ExecutionForm>
    </FormDialog>
  );
}

function TaskLinkForm({
  milestone,
  tasks,
  mode,
}: { milestone: Milestone; tasks: TaskChoice[]; mode: "link" | "unlink" }) {
  const title = mode === "link" ? "Link task" : "Unlink task";
  return (
    <FormDialog
      title={title}
      trigger={title}
      triggerLabel={`${title} for ${milestone.title}`}
      description={milestone.title}
    >
      <ExecutionForm
        projectId={milestone.projectId}
        operation={mode === "link" ? "link_task" : "unlink_task"}
        record={milestone}
        label={title}
      >
        <label>
          Project task
          <select name="taskId" defaultValue="" required>
            <option value="" disabled>
              Choose a task
            </option>
            {tasks.map((task) => (
              <option key={task.id} value={task.id}>
                {task.title} · {label(task.status)}
              </option>
            ))}
          </select>
        </label>
      </ExecutionForm>
    </FormDialog>
  );
}

function MilestoneRow({
  record,
  canManage,
  taskChoices,
  canMoveUp = false,
  canMoveDown = false,
}: {
  record: Milestone;
  canManage: boolean;
  taskChoices: TaskChoice[];
  canMoveUp?: boolean;
  canMoveDown?: boolean;
}) {
  const readyToFinish =
    canManage &&
    !record.archivedAt &&
    record.statuses.includes("completed") &&
    record.status !== "completed" &&
    record.tasks.length > 0 &&
    record.tasks.every((task) => task.status === "done");
  const linkedIds = new Set(record.tasks.map((task) => task.id));
  const unlinked = taskChoices.filter((task) => !linkedIds.has(task.id));
  const dates = [
    record.targetDate ? `Target ${date(record.targetDate)}` : null,
    record.completedAt ? `Completed ${date(record.completedAt)}` : null,
    record.archivedAt ? `Archived ${date(record.archivedAt)}` : null,
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <li>
      <div className="project-execution-row-heading">
        <strong>{record.title}</strong>
        <Badge>{label(record.status)}</Badge>
      </div>
      {dates ? <small>{dates}</small> : null}
      {record.description ? <p className="record-body">{record.description}</p> : null}
      {record.tasks.length ? (
        <ul className="project-execution-tasks" aria-label="Linked project tasks">
          {record.tasks.map((task) => (
            <li key={task.id}>
              <a href={`#task-${task.id}`}>
                <TaskTick status={task.status} />
                <span>{task.title}</span>
                {task.status === "done" || task.status === "todo" ? null : (
                  <small>{label(task.status)}</small>
                )}
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="relationship-empty">No active linked tasks.</p>
      )}
      {readyToFinish ? (
        <div className="milestone-ready">
          <p>Every task here is done.</p>
          <ExecutionForm
            projectId={record.projectId}
            operation="edit_milestone"
            record={record}
            label="Add the block"
          >
            <input type="hidden" name="title" value={record.title} />
            <input type="hidden" name="description" value={record.description ?? ""} />
            <input type="hidden" name="targetDate" value={record.targetDate ?? ""} />
            <input type="hidden" name="status" value="completed" />
          </ExecutionForm>
        </div>
      ) : null}
      {canManage && !record.archivedAt ? (
        <div className="project-execution-actions">
          <MilestoneForm projectId={record.projectId} record={record} />
          <MoreActions label={`More actions for ${record.title}`}>
            {unlinked.length ? (
              <TaskLinkForm milestone={record} tasks={unlinked} mode="link" />
            ) : null}
            {record.tasks.length ? (
              <TaskLinkForm milestone={record} tasks={record.tasks} mode="unlink" />
            ) : null}
            {canMoveUp || canMoveDown ? (
              <FormDialog
                title="Reorder milestone"
                trigger="Reorder milestone"
                triggerLabel={`Reorder milestone ${record.title}`}
                description={record.title}
              >
                <ExecutionForm
                  projectId={record.projectId}
                  operation="move_milestone"
                  record={record}
                  label="Move milestone"
                >
                  <label>
                    Direction
                    <select name="direction">
                      {canMoveUp && <option value="up">Move up</option>}
                      {canMoveDown && <option value="down">Move down</option>}
                    </select>
                  </label>
                </ExecutionForm>
              </FormDialog>
            ) : null}
            <FormDialog
              title="Archive milestone"
              trigger="Archive milestone"
              triggerLabel={`Archive milestone ${record.title}`}
              description={`Archive “${record.title}” and keep its task links in project history.`}
            >
              <ExecutionForm
                projectId={record.projectId}
                operation="archive_milestone"
                record={record}
                label="Archive milestone"
              />
            </FormDialog>
          </MoreActions>
        </div>
      ) : null}
    </li>
  );
}

function UpdateForm({ projectId, record }: { projectId: string; record?: Update }) {
  const title = record ? "Edit update" : "Post update";
  return (
    <FormDialog
      title={title}
      trigger={title}
      triggerLabel={
        record
          ? `Edit update by ${record.authorName} on ${timestamp(record.reportedAt)}`
          : undefined
      }
      description="Share what moved forward, what is blocked, and what comes next."
    >
      <ExecutionForm
        projectId={projectId}
        operation={record ? "edit_update" : "publish_update"}
        record={record}
        label={record ? "Save update" : "Post update"}
      >
        <label>
          Progress summary
          <textarea
            name="summary"
            rows={3}
            maxLength={4000}
            required
            defaultValue={record?.summary}
          />
        </label>
        <label>
          Blockers (optional)
          <textarea
            name="blockers"
            rows={2}
            maxLength={4000}
            defaultValue={record?.blockers ?? ""}
          />
        </label>
        <label>
          Next steps (optional)
          <textarea
            name="nextSteps"
            rows={2}
            maxLength={4000}
            defaultValue={record?.nextSteps ?? ""}
          />
        </label>
        <details className="project-execution-period" open={Boolean(record?.periodStart)}>
          <summary>Reporting period (optional)</summary>
          <label>
            Start date
            <input type="date" name="periodStart" defaultValue={record?.periodStart ?? ""} />
          </label>
          <label>
            End date
            <input type="date" name="periodEnd" defaultValue={record?.periodEnd ?? ""} />
          </label>
        </details>
      </ExecutionForm>
    </FormDialog>
  );
}

function OutcomeForm({ projectId, record }: { projectId: string; record?: Outcome }) {
  const title = record ? "Edit outcome" : "Record outcome";
  return (
    <FormDialog
      title={title}
      trigger={title}
      triggerLabel={
        record ? `Edit ${label(record.category)} outcome on ${date(record.outcomeDate)}` : undefined
      }
      description="Capture a result and any evidence that supports it."
    >
      <ExecutionForm
        projectId={projectId}
        operation={record ? "edit_outcome" : "record_outcome"}
        record={record}
        label={record ? "Save outcome" : title}
      >
        <label>
          Category
          <select name="category" defaultValue={record?.category ?? ""} required>
            <option value="" disabled>
              Choose a category
            </option>
            {outcomeCategory.enumValues.map((category) => (
              <option value={category} key={category}>
                {label(category)}
              </option>
            ))}
          </select>
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            maxLength={4000}
            required
            defaultValue={record?.description}
          />
        </label>
        <label>
          Outcome date
          <input name="outcomeDate" type="date" required defaultValue={record?.outcomeDate} />
        </label>
        <label>
          Evidence URL (optional)
          <input
            name="evidenceUrl"
            type="url"
            maxLength={2048}
            defaultValue={record?.evidenceUrl ?? ""}
          />
        </label>
      </ExecutionForm>
    </FormDialog>
  );
}

export function ProjectExecutionSections({
  projectId,
  data,
}: { projectId: string; data: ProjectExecution }) {
  const { canManage, canPublish, milestones, updates, outcomes, taskChoices } = data;
  const active = milestones.filter((item) => !item.archivedAt);
  const archived = milestones.filter((item) => item.archivedAt);
  const counted = active.filter((item) => item.status !== "cancelled");
  const built = counted.filter((item) => item.status === "completed").length;
  return (
    <>
      <RecordSection
        title="Milestones"
        action={canManage ? <MilestoneForm projectId={projectId} /> : undefined}
      >
        {counted.length ? (
          <div className="milestone-chain">
            <BlockChain total={counted.length} filled={built} />
            <p>
              <strong>
                {built === counted.length ? "Shipped" : `${built} of ${counted.length} built`}
              </strong>
              <span>
                {built === counted.length
                  ? "Every milestone is done."
                  : `Next: ${counted.find((item) => item.status !== "completed")?.title}`}
              </span>
            </p>
          </div>
        ) : null}
        {active.length ? (
          <ul className="relationship-records project-execution-records">
            {active.map((record, index) => (
              <MilestoneRow
                key={record.id}
                record={record}
                canManage={canManage}
                taskChoices={taskChoices}
                canMoveUp={index > 0}
                canMoveDown={index < active.length - 1}
              />
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">
            No active milestones. Project checkpoints will appear here.
          </p>
        )}
        {archived.length ? (
          <details className="project-execution-archive">
            <summary>Archived milestones ({archived.length})</summary>
            <ul className="relationship-records project-execution-records">
              {archived.map((record) => (
                <MilestoneRow key={record.id} record={record} canManage={false} taskChoices={[]} />
              ))}
            </ul>
          </details>
        ) : null}
      </RecordSection>
      <RecordSection
        title="Progress updates"
        action={canPublish ? <UpdateForm projectId={projectId} /> : undefined}
      >
        {updates.length ? (
          <ul className="relationship-records project-execution-records">
            {updates.map((update) => (
              <li key={update.id}>
                <div className="project-execution-row-heading">
                  <h3>{update.authorName}</h3>
                  <small>
                    <time dateTime={update.reportedAt.toISOString()}>
                      {timestamp(update.reportedAt)}
                    </time>
                    {update.updatedAt > update.createdAt ? " · Edited" : null}
                  </small>
                </div>
                {update.periodStart && update.periodEnd ? (
                  <small>
                    Reporting period {date(update.periodStart)} – {date(update.periodEnd)}
                  </small>
                ) : null}
                <p className="record-body">{update.summary}</p>
                {update.blockers || update.nextSteps ? (
                  <dl className="project-execution-update-details">
                    {update.blockers ? (
                      <div>
                        <dt>Blockers</dt>
                        <dd>{update.blockers}</dd>
                      </div>
                    ) : null}
                    {update.nextSteps ? (
                      <div>
                        <dt>Next steps</dt>
                        <dd>{update.nextSteps}</dd>
                      </div>
                    ) : null}
                  </dl>
                ) : null}
                {update.canEdit ? (
                  <div className="project-execution-actions">
                    <UpdateForm projectId={projectId} record={update} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No updates have been posted yet.</p>
        )}
      </RecordSection>
      <RecordSection
        title="Outcomes"
        action={canManage ? <OutcomeForm projectId={projectId} /> : undefined}
      >
        {outcomes.length ? (
          <ul className="relationship-records project-execution-records">
            {outcomes.map((outcome) => (
              <li key={outcome.id}>
                <div className="project-execution-row-heading">
                  <strong>{label(outcome.category)}</strong>
                  <small>
                    <time dateTime={outcome.outcomeDate}>{date(outcome.outcomeDate)}</time> ·{" "}
                    {outcome.recorderName}
                  </small>
                </div>
                <p className="record-body">{outcome.description}</p>
                {outcome.evidenceUrl ? (
                  <a
                    className="project-execution-evidence"
                    href={outcome.evidenceUrl}
                    rel="noreferrer"
                    target="_blank"
                  >
                    View evidence <span className="sr-only">(opens in a new tab)</span>
                  </a>
                ) : null}
                {canManage ? (
                  <div className="project-execution-actions">
                    <OutcomeForm projectId={projectId} record={outcome} />
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No outcomes have been recorded yet.</p>
        )}
      </RecordSection>
    </>
  );
}
