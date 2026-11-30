import { BoardMeetingForm } from "@/app/components/meeting-forms";
import { Badge, DueDate, PageHeader, SectionTabs } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { MeetingForm } from "@/app/components/workspace-forms";
import { isBoardReader } from "@/lib/authz/board";
import { requirePagePrincipal } from "@/lib/authz/guards";
import {
  canCreateBoardMeeting,
  getLatestMinutesUrl,
  listDecisions,
  listMeetingDirectory,
} from "@/lib/meetings/service";
import { listReadableTasks } from "@/lib/tasks/service";
import { date, label, plural, taskHref } from "@/lib/workspace/presentation";
import { listTeams, listWritableTeams } from "@/lib/workspace/service";

export default async function MeetingsPage({
  searchParams,
}: { searchParams: Promise<{ view?: string }> }) {
  const p = await requirePagePrincipal();
  const [meetings, decisions, tasks, teams, writable, boardManager, minutesUrl, boardReader] =
    await Promise.all([
      listMeetingDirectory(p.memberId),
      listDecisions(p.memberId),
      listReadableTasks(p.memberId),
      listTeams(p.memberId),
      listWritableTeams(p.memberId),
      canCreateBoardMeeting(p.memberId),
      getLatestMinutesUrl(p.memberId),
      isBoardReader(p.memberId),
    ]);
  const requested = (await searchParams).view;
  const view = requested === "decisions" || requested === "actions" ? requested : "meetings";
  // Provenance is already redacted per viewer; only visible, active meetings are listed here.
  const titles = new Map(meetings.map((meeting) => [meeting.id, meeting.title]));
  const actions = tasks.filter((task) => task.meetingId && titles.has(task.meetingId));
  const kindLabel = (kind: string, teamName: string | null) =>
    kind === "board" ? "Board" : (teamName ?? "Vertical");
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Meetings & Decisions"
          description="Board and vertical meetings, decisions and the action items they produce."
          action={
            boardManager || writable.length ? (
              <div className="page-actions">
                {writable.length ? <MeetingForm teams={writable} /> : null}
                {boardManager ? <BoardMeetingForm defaultMinutesUrl={minutesUrl} /> : null}
              </div>
            ) : undefined
          }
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
            columns={["Meeting", "Type", "Date", "Status", "Outcomes"]}
            filters={[
              ...(boardReader
                ? [
                    {
                      key: "kind",
                      label: "All meeting types",
                      options: [
                        { value: "board", label: "Board meetings" },
                        { value: "vertical", label: "Vertical meetings" },
                      ],
                    },
                  ]
                : []),
              {
                key: "team",
                label: "All verticals",
                options: teams.map((team) => ({ value: team.id, label: team.name })),
              },
            ]}
            rows={meetings.map((meeting) => {
              const actionCount = actions.filter((task) => task.meetingId === meeting.id).length;
              return {
                id: meeting.id,
                href: `/meetings/${meeting.id}`,
                search: `${meeting.search} ${meeting.teamName ?? "board"}`,
                filters: { kind: meeting.kind, team: meeting.teamId ?? "" },
                cells: [
                  meeting.title,
                  meeting.kind === "board" ? (
                    <Badge key="kind" tone="accent">
                      Board
                    </Badge>
                  ) : (
                    kindLabel(meeting.kind, meeting.teamName)
                  ),
                  date(meeting.heldAt),
                  meeting.status ? (
                    <Badge key="status">{label(meeting.status)}</Badge>
                  ) : (
                    <span className="muted" key="status">
                      Recorded
                    </span>
                  ),
                  `${plural(meeting.decisionCount, "decision")} · ${plural(actionCount, "action")}`,
                ],
                sort: [
                  meeting.title,
                  kindLabel(meeting.kind, meeting.teamName),
                  meeting.heldAt.toISOString(),
                  meeting.status ?? "",
                  String(meeting.decisionCount + actionCount).padStart(4, "0"),
                ],
              };
            })}
          />
        ) : view === "decisions" ? (
          <WorkspaceDirectory
            label="Decisions"
            defaultSort="-3"
            columns={["Decision", "Meeting", "Responsible", "Decided", "Status"]}
            filters={[
              {
                key: "kind",
                label: "All meeting types",
                options: [
                  { value: "board", label: "Board decisions" },
                  { value: "vertical", label: "Vertical decisions" },
                ],
              },
              {
                key: "state",
                label: "Current and superseded",
                options: [
                  { value: "current", label: "Current" },
                  { value: "superseded", label: "Superseded" },
                ],
              },
              {
                key: "team",
                label: "All verticals",
                options: teams.map((team) => ({ value: team.id, label: team.name })),
              },
            ]}
            rows={decisions.map((decision) => ({
              id: decision.record.id,
              href: `/meetings/${decision.record.meetingId}#decision-${decision.record.id}`,
              search: `${decision.record.title} ${decision.record.description} ${decision.record.rationale} ${decision.meetingTitle}`,
              filters: {
                kind: decision.meetingKind,
                state: decision.superseded ? "superseded" : "current",
                team: [decision.record.teamId ?? "", decision.teamId ?? ""],
              },
              cells: [
                decision.record.title,
                decision.meetingTitle,
                decision.responsibleTeamName ??
                  (decision.meetingKind === "board" ? "Board" : (decision.teamName ?? "")),
                decision.decidedOn ? date(decision.decidedOn) : "Date unknown",
                decision.superseded ? (
                  <Badge key="state" tone="warning">
                    Superseded
                  </Badge>
                ) : (
                  <Badge key="state" tone="success">
                    Current
                  </Badge>
                ),
              ],
              sort: [
                decision.record.title,
                decision.meetingTitle,
                decision.responsibleTeamName ?? "",
                decision.decidedOn ?? "",
                decision.superseded ? "1" : "0",
              ],
            }))}
          />
        ) : (
          <WorkspaceDirectory
            label="Action items"
            defaultSort="4"
            columns={["Action item", "Meeting", "Owner", "Status", "Due date"]}
            filters={[
              {
                key: "status",
                label: "All statuses",
                options: ["todo", "in_progress", "in_review", "blocked", "done"].map((value) => ({
                  value,
                  label: label(value),
                })),
              },
              ...(boardReader
                ? [
                    {
                      key: "visibility",
                      label: "All visibility",
                      options: [
                        { value: "restricted", label: "Restricted" },
                        { value: "published", label: "Published" },
                        { value: "standard", label: "Vertical meeting" },
                      ],
                    },
                  ]
                : []),
            ]}
            rows={actions.map((task) => ({
              id: task.id,
              href: taskHref(task),
              search: `${task.title} ${task.projectName ?? ""} ${task.teamName}`,
              filters: { status: task.status, visibility: task.boardVisibility ?? "standard" },
              cells: [
                <span className="meeting-cell" key="title">
                  {task.title}
                  {task.boardVisibility === "restricted" ? (
                    <Badge tone="warning">Restricted</Badge>
                  ) : null}
                </span>,
                (task.meetingId && titles.get(task.meetingId)) ?? "",
                `${task.assigneeName ?? "Unassigned"} · ${task.projectName ?? task.teamName}`,
                <Badge key="status">{label(task.status)}</Badge>,
                <DueDate key="due" value={task.dueDate} complete={task.status === "done"} />,
              ],
              sort: [
                task.title,
                (task.meetingId && titles.get(task.meetingId)) ?? "",
                task.assigneeName ?? "",
                task.status,
                task.dueDate ?? "9999",
              ],
            }))}
          />
        )}
      </div>
    </main>
  );
}
