import { db } from "@/db/client";
import { accessRequest, member, team, teamMembership } from "@/db/schema";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm, canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import { listOrganizations, listPipeline } from "@/lib/crm/service";
import { listAssignedTasks } from "@/lib/tasks/service";
import { finishedThisWeek } from "@/lib/workspace/momentum";
import { taskHref } from "@/lib/workspace/presentation";
import { listDocuments, listEvents, listMeetings, listProjects } from "@/lib/workspace/service";
import { ArrowRightIcon } from "@radix-ui/react-icons";
import { count, eq } from "drizzle-orm";
import Link from "next/link";
import { BlockChain } from "./components/blocks";
import { FollowUpForm, NewDealForm } from "./components/crm-forms";
import { Avatar, Badge } from "./components/ui";
import { TaskForm, TaskStatus } from "./components/workspace-forms";

function shortDate(value: string | Date) {
  return new Date(
    typeof value === "string" && value.length === 10 ? `${value}T00:00:00Z` : value,
  ).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}
const longDate = (value: Date) =>
  value.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
const when = (value: Date) =>
  `${longDate(value)}, ${value.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", timeZone: "UTC" })} UTC`;
function overdueReason(date: string | null, today: string, subject = "Follow-up") {
  const days = Math.max(1, Math.floor((Date.parse(today) - Date.parse(date ?? today)) / 86400000));
  return `${subject} overdue (${days} ${days === 1 ? "day" : "days"})`;
}

export default async function Home() {
  const principal = await requirePagePrincipal();
  const [hasCrmAccess, canWriteCrm] = await Promise.all([
    authorizeCrm(principal.memberId, "read"),
    authorizeCrm(principal.memberId, "write"),
  ]);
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
    finished,
    [me],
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
    finishedThisWeek(principal.memberId),
    db
      .select({ name: member.displayName })
      .from(member)
      .where(eq(member.personId, principal.memberId)),
  ]);
  const createProjects = projects.filter((record) => record.canEditTasks && record.role);
  const refreshed = new Date();
  const today = refreshed.toISOString().slice(0, 10);
  const weekEnd = new Date(`${today}T00:00:00Z`);
  weekEnd.setUTCDate(weekEnd.getUTCDate() + 7);
  const inWeek = (date: Date) => date >= new Date(`${today}T00:00:00Z`) && date <= weekEnd;
  const openTasks = tasks.filter((task) => task.status !== "done");
  const nextEvents = events.filter(({ record }) => inWeek(record.startsAt));
  // "Needs you" is your own work. Other people's follow-ups stay one click away in the counts.
  const due = (date: string | null) => date !== null && date <= weekEnd.toISOString().slice(0, 10);
  const todo = [
    ...openTasks
      .filter((task) => due(task.dueDate))
      .map((task) => ({
        id: `task-${task.id}`,
        href: taskHref(task),
        title: task.title,
        badge: task.projectName ?? task.teamName,
        context: `Task in ${task.projectName ?? task.teamName}`,
        date: task.dueDate ?? today,
        overdue: overdueReason(task.dueDate, today, "Task"),
        action: task.canEdit ? <TaskStatus id={task.id} status={task.status} /> : null,
      })),
    ...[...overdue, ...upcoming]
      .filter((item) => !item.ownerId || item.ownerId === principal.memberId)
      .map((item) => ({
        id: `relationship-${item.id}`,
        href: `/deals/${item.id}`,
        title: item.title,
        badge: item.organizationName,
        context: [item.organizationName, item.nextStep, item.ownerName ?? "No owner yet"]
          .filter(Boolean)
          .join(" · "),
        date: item.nextFollowUp ?? today,
        overdue: overdueReason(item.nextFollowUp, today),
        action: canWriteCrm ? <FollowUpForm record={item} /> : null,
      })),
  ].sort((a, b) => a.date.localeCompare(b.date));
  const groups = [
    { id: "attention", name: "Overdue", items: todo.filter((item) => item.date < today) },
    { id: "today", name: "Today", items: todo.filter((item) => item.date === today) },
    { id: "upcoming", name: "This week", items: todo.filter((item) => item.date > today) },
  ].filter((group) => group.items.length);
  const total = finished + todo.length;
  // At most eight blocks. A long week keeps the proportion, and the sentence keeps the real count.
  const blocks = Math.min(total, 8);
  const filled = total > 8 ? Math.floor((finished / total) * 8) : finished;
  const recent = [
    ...organizations.map((record) => ({
      id: `relationship-${record.id}`,
      title: record.name,
      context: "Organization added",
      date: record.createdAt,
      href: `/organizations/${record.id}`,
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
      context: `Vertical joined · Current role: ${record.role}`,
      date: record.joinedAt,
      href: `/teams/${record.id}`,
    })),
  ]
    .sort((a, b) => b.date.getTime() - a.date.getTime())
    .slice(0, 5);
  const schedule = [
    ...events
      .filter(({ record }) => record.startsAt >= refreshed)
      .map(({ record, teamName }) => ({
        id: record.id,
        kind: "Event",
        title: record.title,
        team: teamName,
        at: record.startsAt,
        href: `/calendar/${record.id}`,
      })),
    ...meetings
      .filter(
        ({ record }) =>
          record.heldAt >= refreshed && !["cancelled", "held"].includes(record.status ?? ""),
      )
      .map(({ record, teamName }) => ({
        id: record.id,
        kind: "Meeting",
        title: record.title,
        team: teamName ?? "Board",
        at: record.heldAt,
        href: `/meetings/${record.id}`,
      })),
  ].sort((x, y) => x.at.getTime() - y.at.getTime());
  const nextMeeting = schedule.find((item) => item.kind === "Meeting");
  const comingUp = schedule.filter((item) => item !== nextMeeting && inWeek(item.at)).slice(0, 4);
  const metrics = [
    {
      label: "Active projects",
      value: projects.filter((project) => project.status === "active").length,
      href: "/projects?status=active",
    },
    {
      label: "Open tasks",
      value: openTasks.length,
      href: "/work",
    },
    {
      label: "Upcoming events",
      value: nextEvents.length,
      href: "/calendar",
    },
    hasCrmAccess
      ? {
          label: "Active organizations",
          value: organizations.length,
          href: "/organizations",
        }
      : {
          label: "Your teams",
          value: memberships.length,
          href: "/teams",
        },
    ...(hasCrmAccess
      ? [
          {
            label: "Overdue follow-ups",
            value: overdue.length,
            href: "/deals?view=overdue",
          },
          {
            label: "Upcoming follow-ups",
            value: upcoming.length,
            href: "/deals?view=next7",
          },
        ]
      : []),
    administration
      ? { label: "Active members", value: administration.members.length, href: "/admin/access" }
      : {
          label: "Lead assignments",
          value: memberships.filter((entry) => entry.role === "lead").length,
          href: "/settings",
        },
  ];
  return (
    <main className="workspace-shell overview-page">
      <div className="workspace-content">
        <header className="page-heading home-heading">
          <div className="page-heading-copy">
            <p>
              <time dateTime={refreshed.toISOString()}>{longDate(refreshed)}</time>
            </p>
            <h1>
              {todo.length
                ? `${todo.length} ${todo.length === 1 ? "thing needs" : "things need"} you`
                : "Nothing needs you"}
            </h1>
            <p>
              {total
                ? `${finished} of ${total} finished this week. Each one adds a block.`
                : "Nothing is due this week. Enjoy the quiet."}
            </p>
          </div>
          {blocks ? <BlockChain total={blocks} filled={filled} /> : null}
          <Link className="home-settings" href="/settings" aria-label="Settings">
            <Avatar name={me?.name ?? "You"} />
          </Link>
        </header>
        <nav className="home-counts" aria-label="At a glance">
          {metrics.map((metric) => (
            <Link
              key={metric.label}
              href={metric.href}
              aria-label={`${metric.label}: ${metric.value}`}
            >
              <strong>{metric.value}</strong> {metric.label.toLowerCase()}
            </Link>
          ))}
        </nav>
        <div className="home-columns">
          <div className="home-todo">
            {createProjects.length || organizations.length ? (
              <div className="page-actions">
                {createProjects.length ? (
                  <TaskForm projects={createProjects} assigneeId={principal.memberId} />
                ) : null}
                {canWriteCrm && organizations.length ? (
                  <NewDealForm organizations={organizations} />
                ) : null}
              </div>
            ) : null}
            {groups.map((group) => (
              <section key={group.id} aria-labelledby={`${group.id}-heading`}>
                <h2 id={`${group.id}-heading`}>{group.name}</h2>
                <ul className="todo-list">
                  {group.items.map((item) => (
                    <li key={item.id}>
                      <Avatar name={item.badge} />
                      <span className="todo-copy">
                        <Link href={item.href}>{item.title}</Link>
                        <small>{item.context}</small>
                      </span>
                      <time dateTime={item.date}>
                        {group.id === "attention"
                          ? item.overdue
                          : group.id === "today"
                            ? "Today"
                            : shortDate(item.date)}
                      </time>
                      {item.action ?? (
                        <Link className="button button-secondary" href={item.href}>
                          Open
                        </Link>
                      )}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
            {todo.length ? null : (
              <div className="home-clear">
                <p>{finished ? "Chain complete" : "All clear"}</p>
                <small>
                  {finished
                    ? "Everything due this week is done."
                    : "Tasks and follow-ups that are due soon appear here."}
                </small>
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
          </div>
          <aside className="home-side">
            {nextMeeting ? (
              <Link className="next-meeting" href={nextMeeting.href}>
                <small>Next meeting</small>
                <strong>{nextMeeting.title}</strong>
                <time dateTime={nextMeeting.at.toISOString()}>{when(nextMeeting.at)}</time>
              </Link>
            ) : null}
            {comingUp.length ? (
              <section className="overview-panel" aria-labelledby="schedule-heading">
                <div className="panel-heading">
                  <h2 id="schedule-heading">Coming up</h2>
                  <Link href="/calendar">Calendar</Link>
                </div>
                <ul className="overview-records">
                  {comingUp.map((item) => (
                    <li key={item.id}>
                      <Link href={item.href}>
                        <span className="overview-record-copy">
                          <strong>{item.title}</strong>
                          <small>
                            {item.team} · {when(item.at)}
                          </small>
                        </span>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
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
                    New projects, team assignments, meeting notes and organizations appear here as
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
          </aside>
        </div>
        <p className="overview-note">Only records you can access are included. Times are in UTC.</p>
      </div>
    </main>
  );
}
