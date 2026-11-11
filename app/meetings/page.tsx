import { Badge, PageHeader, SectionTabs } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { MeetingForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { date, label, plural } from "@/lib/workspace/presentation";
import {
  listDecisions,
  listMeetings,
  listTasks,
  listTeams,
  listWritableTeams,
} from "@/lib/workspace/service";
export default async function MeetingsPage({
  searchParams,
}: { searchParams: Promise<{ view?: string }> }) {
  const p = await requirePagePrincipal();
  const [meetings, decisions, tasks, teams, writable] = await Promise.all([
    listMeetings(p.memberId),
    listDecisions(p.memberId),
    listTasks(p.memberId),
    listTeams(p.memberId),
    listWritableTeams(p.memberId),
  ]);
  const requested = (await searchParams).view;
  const view = requested === "decisions" || requested === "actions" ? requested : "meetings";
  const ids = new Set(meetings.map((item) => item.record.id));
  const actions = tasks.filter((task) => task.meetingId && ids.has(task.meetingId));
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Meetings & Decisions"
          description="Meeting notes, key decisions and action items."
          action={writable.length ? <MeetingForm teams={writable} /> : undefined}
        />
        <SectionTabs
          label="Meetings and decisions views"
          tabs={[
            {
              label: "Meetings",
              href: "/meetings",
              active: view === "meetings",
              count: meetings.length,
            },
            {
              label: "Decisions",
              href: "/meetings?view=decisions",
              active: view === "decisions",
              count: decisions.length,
            },
            {
              label: "Action items",
              href: "/meetings?view=actions",
              active: view === "actions",
              count: actions.length,
            },
          ]}
        />
        {view === "meetings" ? (
          <WorkspaceDirectory
            label="Meetings"
            defaultSort="-2"
            columns={["Meeting", "Team", "Date", "Outcomes"]}
            filters={[
              {
                key: "team",
                label: "All teams",
                options: teams.map((team) => ({ value: team.id, label: team.name })),
              },
            ]}
            rows={meetings.map(({ record, teamName }) => ({
              id: record.id,
              href: `/meetings/${record.id}`,
              search: `${record.title} ${record.notes} ${teamName}`,
              filters: { team: record.teamId },
              cells: [
                record.title,
                teamName,
                date(record.heldAt),
                `${plural(decisions.filter((item) => item.record.meetingId === record.id).length, "decision")} · ${plural(actions.filter((task) => task.meetingId === record.id).length, "action")}`,
              ],
              sort: [record.title, teamName, record.heldAt.toISOString(), ""],
            }))}
          />
        ) : view === "decisions" ? (
          <WorkspaceDirectory
            label="Decisions"
            columns={["Decision", "Meeting", "Team", "Recorded"]}
            rows={decisions.map(({ record, meetingTitle, teamName }) => ({
              id: record.id,
              href: `/meetings/${record.meetingId}#decision-${record.id}`,
              search: `${record.title} ${record.rationale} ${meetingTitle}`,
              cells: [record.title, meetingTitle, teamName, date(record.createdAt)],
              sort: [record.title, meetingTitle, teamName, record.createdAt.toISOString()],
            }))}
          />
        ) : (
          <WorkspaceDirectory
            label="Action items"
            columns={["Action item", "Project", "Status", "Due date"]}
            rows={actions.map((task) => ({
              id: task.id,
              href: `/projects/${task.projectId}#task-${task.id}`,
              search: `${task.title} ${task.projectName}`,
              cells: [
                task.title,
                task.projectName,
                <Badge key="status">{label(task.status)}</Badge>,
                date(task.dueDate),
              ],
              sort: [task.title, task.projectName, task.status, task.dueDate ?? "9999"],
            }))}
          />
        )}
      </div>
    </main>
  );
}
