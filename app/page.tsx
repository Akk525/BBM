import { db } from "@/db/client";
import { accessRequest, team, teamMembership } from "@/db/schema";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm, canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import { listOrganizations, listPipeline } from "@/lib/crm/service";
import { listAssignedTasks } from "@/lib/tasks/service";
import { taskHref } from "@/lib/workspace/presentation";
import { listDocuments, listEvents, listMeetings, listProjects } from "@/lib/workspace/service";
import {
  ArrowRightIcon,
  BackpackIcon,
  CalendarIcon,
  CheckCircledIcon,
  CubeIcon,
  PersonIcon,
} from "@radix-ui/react-icons";
import { count, eq } from "drizzle-orm";
import Link from "next/link";
import { Avatar, Badge, PageHeader } from "./components/ui";

function shortDate(value: string | Date) {
  return new Date(
    typeof value === "string" && value.length === 10 ? `${value}T00:00:00Z` : value,
  ).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
function overdueReason(date: string | null, today: string, subject = "Follow-up") {
  const days = Math.max(1, Math.floor((Date.parse(today) - Date.parse(date ?? today)) / 86400000));
  return `${subject} overdue (${days} ${days === 1 ? "day" : "days"})`;
}

export default async function Home() {
  const principal = await requirePagePrincipal();
  const hasCrmAccess = await authorizeCrm(principal.memberId, "read");
  const isAdmin = canManageMembers(principal);
  const [
    memberships,
    administration,
    organizations,
    overdue,
    upcoming,
    pendingRows,
    projects,
    tasks,
    events,
    meetings,
    documents,
  ] = await Promise.all([
    db
      .select({
        id: team.id,
        name: team.name,
        role: teamMembership.role,
        joinedAt: teamMembership.joinedAt,
      })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(teamMembership.memberId, principal.memberId)),
    isAdmin ? listTeamAccess(principal.memberId) : Promise.resolve(null),
    hasCrmAccess ? listOrganizations(principal.memberId) : Promise.resolve([]),
    hasCrmAccess ? listPipeline(principal.memberId, { due: "overdue" }) : Promise.resolve([]),
    hasCrmAccess ? listPipeline(principal.memberId, { due: "next7" }) : Promise.resolve([]),
    isAdmin
      ? db.select({ total: count() }).from(accessRequest).where(eq(accessRequest.status, "pending"))
      : Promise.resolve([{ total: 0 }]),
    listProjects(principal.memberId),
    // The canonical assigned-work reader, shared with My Work: project and vertical-only tasks.
    listAssignedTasks(principal.memberId),
    listEvents(principal.memberId),
    listMeetings(principal.memberId),
    listDocuments(principal.memberId),
  ]);
  const refreshed = new Date();
  const today = refreshed.toISOString().slice(0, 10);
  const weekEnd = new Date(`${today}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const inWeek = (date: Date) => date >= new Date(`${today}T00:00:00Z`) && date <= weekEnd;
  const openTasks = tasks.filter((task) => task.status !== "done");
  const overdueTasks = openTasks.filter((task) => task.dueDate && task.dueDate < today);
  const nextEvents = events.filter(({ record }) => inWeek(record.startsAt));
  const attention = [
    ...overdueTasks.map((task) => ({
      id: `task-${task.id}`,
      href: taskHref(task),
      title: task.title,
      context: `${task.projectName ?? task.teamName} · ${task.assigneeName ?? "Unassigned"}`,
      reason: overdueReason(task.dueDate, today, "Task"),
      date: task.dueDate ?? today,
      kind: "task",
    })),
    ...overdue.map((item) => ({
      id: `relationship-${item.id}`,
      href: `/crm/opportunities/${item.id}`,
      title: item.title,
      context: `${item.organizationName} · ${item.ownerName ?? "Unassigned"}`,
      reason: overdueReason(item.nextFollowUp, today),
      date: item.nextFollowUp ?? today,
      kind: "relationship",
    })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 4);
  const recent = [
    ...organizations.map((record) => ({
      id: `relationship-${record.id}`,
      title: record.name,
      context: "Relationship added",
      date: record.createdAt,
      href: `/crm/${record.id}`,
    })),
    ...projects.map((record) => ({
      id: `project-${record.id}`,
      title: record.name,
      context: record.updatedAt > record.createdAt ? "Project updated" : "Project added",
      date: record.updatedAt,
      href: `/projects/${record.id}`,
    })),
    ...documents.map(({ record }) => ({
      id: `document-${record.id}`,
      title: record.title,
      context: record.updatedAt > record.createdAt ? "Document updated" : "Document added",
      date: record.updatedAt,
      href: `/documents/${record.id}`,
    })),
    ...meetings.map(({ record }) => ({
      id: `meeting-${record.id}`,
      title: record.title,
      context: "Meeting recorded",
      date: record.updatedAt,
      href: `/meetings/${record.id}`,
    })),
    ...memberships.map((record) => ({
      id: `team-${record.id}`,
      title: record.name,
      context: `Team joined · Current role: ${record.role}`,
      date: record.joinedAt,
      href: `/teams/${record.id}`,
    })),
  ]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 5);
  const schedule = [
    ...nextEvents.map(({ record, teamName }) => ({
      id: `event-${record.id}`,
      title: record.title,
      context: `${teamName} · Event · ${record.startsAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`,
      date: record.startsAt.toISOString(),
      href: `/calendar/${record.id}`,
      kind: "event",
    })),
    ...meetings
      .filter(({ record }) => inWeek(record.heldAt))
      .map(({ record, teamName }) => ({
        id: `meeting-${record.id}`,
        title: record.title,
        context: `${teamName} · Meeting · ${record.heldAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`,
        date: record.heldAt.toISOString(),
        href: `/meetings/${record.id}`,
        kind: "meeting",
      })),
    ...openTasks
      .filter((task) => task.dueDate && inWeek(new Date(`${task.dueDate}T00:00:00Z`)))
      .map((task) => ({
        id: `task-${task.id}`,
        title: task.title,
        context: `${task.projectName ?? task.teamName} · Task due`,
        date: task.dueDate ?? today,
        href: taskHref(task),
        kind: "task",
      })),
    ...upcoming.map((item) => ({
      id: `followup-${item.id}`,
      title: item.title,
      context: `${item.organizationName} · ${item.ownerName ?? "Unassigned"} · Follow-up`,
      date: item.nextFollowUp ?? today,
      href: `/crm/opportunities/${item.id}`,
      kind: "relationship",
    })),
  ]
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 5);
  const metrics = [
    {
      label: "Active projects",
      value: projects.filter((project) => project.status === "active").length,
      hint: "Across your project scope",
      href: "/projects?status=active",
      Icon: BackpackIcon,
    },
    {
      label: "Open tasks",
      value: openTasks.length,
      hint: overdueTasks.length ? `${overdueTasks.length} overdue` : "Assigned to you",
      href: "/work",
      Icon: CheckCircledIcon,
      warning: overdueTasks.length > 0,
    },
    {
      label: "Upcoming events",
      value: nextEvents.length,
      hint: "Next 7 days",
      href: "/calendar",
      Icon: CalendarIcon,
    },
    hasCrmAccess
      ? {
          label: "Active relationships",
          value: organizations.length,
          hint: "Organizations in the directory",
          href: "/crm",
          Icon: CubeIcon,
        }
      : {
          label: "Your teams",
          value: memberships.length,
          hint: "Current team assignments",
          href: "/teams",
          Icon: PersonIcon,
        },
  ];
  return (
    <main className="workspace-shell overview-page">
      <div className="workspace-content">
        <div className="overview-heading">
          <PageHeader
            title="Overview"
            description="The work, people and momentum across your workspace."
          />
          <span className="overview-refreshed">
            Last refreshed{" "}
            <time dateTime={refreshed.toISOString()}>
              {refreshed.toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZone: "UTC",
              })}{" "}
              UTC
            </time>
          </span>
        </div>
        <div className="overview-metrics">
          {metrics.map(({ Icon, ...metric }) => (
            <Link
              key={metric.label}
              className="overview-metric"
              href={metric.href}
              aria-label={`${metric.label}: ${metric.value}`}
              data-tone={metric.warning ? "warning" : undefined}
            >
              <div className="overview-metric-label">
                <span>{metric.label}</span>
                <Icon aria-hidden="true" />
              </div>
              <strong>{metric.value}</strong>
              <small>{metric.hint}</small>
            </Link>
          ))}
        </div>
        <div className="overview-context">
          {hasCrmAccess ? (
            <>
              <Link
                href="/crm/pipeline?due=overdue"
                aria-label={`Overdue follow-ups: ${overdue.length}`}
                data-urgent={overdue.length > 0 || undefined}
              >
                <span className="context-dot" aria-hidden="true" />
                {overdue.length} overdue follow-ups
              </Link>
              <Link
                href="/crm/pipeline?due=next7"
                aria-label={`Upcoming follow-ups: ${upcoming.length}`}
              >
                {upcoming.length} upcoming follow-ups <ArrowRightIcon aria-hidden="true" />
              </Link>
            </>
          ) : null}
          {administration ? (
            <Link
              href="/admin/access"
              aria-label={`Active members: ${administration.members.length}`}
            >
              <PersonIcon aria-hidden="true" />
              {administration.members.length} active members
            </Link>
          ) : (
            <Link
              href="/settings"
              aria-label={`Lead assignments: ${memberships.filter((entry) => entry.role === "lead").length}`}
            >
              <PersonIcon aria-hidden="true" />
              {memberships.filter((entry) => entry.role === "lead").length} lead assignments
            </Link>
          )}
        </div>
        <div className="overview-columns">
          <div className="overview-primary">
            <section className="overview-panel" aria-labelledby="attention-heading">
              <div className="panel-heading">
                <h2 id="attention-heading">Needs attention</h2>
                <Link
                  href={
                    overdueTasks.length || !hasCrmAccess ? "/work" : "/crm/pipeline?due=overdue"
                  }
                >
                  {overdueTasks.length || !hasCrmAccess ? "My work" : "Follow-ups"}{" "}
                  <ArrowRightIcon aria-hidden="true" />
                </Link>
              </div>
              {attention.length ? (
                <ul className="overview-records">
                  {attention.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href}>
                        <span className="record-icon">
                          {item.kind === "task" ? (
                            <CheckCircledIcon aria-hidden="true" />
                          ) : (
                            <CubeIcon aria-hidden="true" />
                          )}
                        </span>
                        <span className="overview-record-copy">
                          <strong>{item.title}</strong>
                          <small>{item.context}</small>
                          <small className="attention-reason">{item.reason}</small>
                        </span>
                        <time className="followup-overdue" dateTime={item.date}>
                          {shortDate(item.date)}
                        </time>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overview-empty">
                  <span className="record-icon">
                    <CheckCircledIcon aria-hidden="true" />
                  </span>
                  <h3>Nothing overdue in your workspace</h3>
                  <p>Assigned tasks and relationship follow-ups that need attention appear here.</p>
                </div>
              )}
              {(pendingRows[0]?.total ?? 0) > 0 ? (
                <p className="panel-footnote">
                  <Link href="/admin/requests">
                    {pendingRows[0]?.total} access{" "}
                    {pendingRows[0]?.total === 1 ? "request" : "requests"} awaiting administrator
                    review
                  </Link>
                </p>
              ) : null}
            </section>
            <section
              className="overview-panel overview-upcoming"
              aria-labelledby="upcoming-heading"
            >
              <div className="panel-heading">
                <h2 id="upcoming-heading">Upcoming</h2>
                <Link
                  href={
                    schedule.some((item) => item.kind !== "relationship") || !hasCrmAccess
                      ? "/calendar"
                      : "/crm/pipeline?due=next7"
                  }
                >
                  {schedule.some((item) => item.kind !== "relationship") || !hasCrmAccess
                    ? "Calendar"
                    : "Follow-ups"}{" "}
                  <ArrowRightIcon aria-hidden="true" />
                </Link>
              </div>
              {schedule.length ? (
                <ul className="overview-records">
                  {schedule.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href} data-kind={item.kind}>
                        <span className="record-icon">
                          {item.kind === "task" ? (
                            <CheckCircledIcon aria-hidden="true" />
                          ) : (
                            <CalendarIcon aria-hidden="true" />
                          )}
                        </span>
                        <span className="overview-record-copy">
                          <strong>{item.title}</strong>
                          <small>{item.context}</small>
                        </span>
                        <time dateTime={item.date}>{shortDate(item.date)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overview-empty">
                  <h3>A little room in the schedule</h3>
                  <p>No events, meetings, assigned deadlines or follow-ups in the next 7 days.</p>
                </div>
              )}
            </section>
          </div>
          <div className="overview-secondary">
            <section className="overview-panel" aria-labelledby="recent-heading">
              <div className="panel-heading">
                <h2 id="recent-heading">Recent updates</h2>
              </div>
              {recent.length ? (
                <ul className="overview-records">
                  {recent.map((record) => (
                    <li key={record.id}>
                      <Link href={record.href}>
                        <Avatar name={record.title} />
                        <span className="overview-record-copy">
                          <strong>{record.title}</strong>
                          <small>{record.context}</small>
                        </span>
                        <time dateTime={record.date.toISOString()}>{shortDate(record.date)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <div className="overview-empty">
                  <h3>No updates yet</h3>
                  <p>
                    New projects, team assignments, meeting notes and relationships appear here as
                    they are recorded.
                  </p>
                </div>
              )}
            </section>
            {!hasCrmAccess ? (
              <section className="overview-panel" aria-labelledby="your-teams-heading">
                <div className="panel-heading">
                  <h2 id="your-teams-heading">Your teams</h2>
                  <Link href="/teams">
                    View teams <ArrowRightIcon aria-hidden="true" />
                  </Link>
                </div>
                {memberships.length ? (
                  <ul className="overview-records">
                    {memberships.map((entry) => (
                      <li key={entry.id}>
                        <Link className="overview-team" href={`/teams/${entry.id}`}>
                          <Avatar name={entry.name} />
                          <span className="overview-record-copy">
                            <strong>{entry.name}</strong>
                            <small>Joined {shortDate(entry.joinedAt)}</small>
                          </span>
                          <Badge>{entry.role}</Badge>
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="overview-empty">
                    <h3>No team assignments yet</h3>
                    <p>An administrator can grant access to your teams.</p>
                  </div>
                )}
              </section>
            ) : null}
          </div>
        </div>
        <p className="overview-note">Only records you can access are included.</p>
      </div>
    </main>
  );
}
