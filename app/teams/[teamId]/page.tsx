import { MembershipControl } from "@/app/admin/access/membership-control";
import { Avatar, Badge, SectionTabs } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { TeamForm } from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { getTeamBoard } from "@/lib/tasks/service";
import { getTeamWorkspace } from "@/lib/teams/service";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label, timestamp } from "@/lib/workspace/presentation";
import Link from "next/link";
import { AddTeamMember } from "./membership-editor";
import { TeamBoard } from "./team-board";

export default async function TeamPage({
  params,
  searchParams,
}: {
  params: Promise<{ teamId: string }>;
  searchParams?: Promise<{ tab?: string; task?: string }>;
}) {
  const p = await requirePagePrincipal();
  const { teamId } = await params;
  const { record, people, projects, documents, meetings, events, candidates, canManage } =
    await recordOr404(() => getTeamWorkspace(p.memberId, teamId));
  const query = await searchParams;
  const requested = query?.tab;
  const tab = ["members", "related", "board"].includes(requested ?? "") ? requested : "overview";
  const board = tab === "board" ? await recordOr404(() => getTeamBoard(p.memberId, teamId)) : null;
  const leads = people.filter((person) => person.role === "lead");
  const related = [
    ...projects.map((item) => ({ ...item, kind: "Project", href: `/projects/${item.id}` })),
    ...documents.map((item) => ({ ...item, kind: "Document", href: `/documents/${item.id}` })),
    ...meetings.map((item) => ({ ...item, kind: "Meeting", href: `/meetings/${item.id}` })),
    ...events.map((item) => ({ ...item, kind: "Event", href: `/calendar/${item.id}` })),
  ];
  return (
    <WorkspaceRecord
      title={record.name}
      description="Vertical workspace"
      backHref="/teams"
      backLabel="Verticals"
      action={canManage ? <TeamForm record={record} /> : undefined}
      properties={[
        { label: "Members", value: people.length },
        {
          label: "Vertical leads",
          value: leads.length ? leads.map((person) => person.name).join(", ") : "No lead assigned",
        },
        { label: "Vertical info updated", value: timestamp(record.updatedAt) },
        { label: "Created", value: date(record.createdAt) },
        { label: "Vertical key", value: <code>{record.slug}</code> },
      ]}
    >
      <SectionTabs
        label="Vertical sections"
        tabs={[
          { label: "Overview", href: `/teams/${teamId}`, active: tab === "overview" },
          {
            label: "Members",
            href: `/teams/${teamId}?tab=members`,
            active: tab === "members",
            count: people.length,
          },
          { label: "Board", href: `/teams/${teamId}?tab=board`, active: tab === "board" },
          {
            label: "Related records",
            href: `/teams/${teamId}?tab=related`,
            active: tab === "related",
          },
        ]}
      />
      {board ? (
        <TeamBoard
          key={teamId}
          teamId={teamId}
          teamName={record.name}
          people={board.people}
          projects={board.projects}
          projectMembers={board.projectMembers}
          canCreate={board.canCreate}
          initialTask={query?.task}
          today={new Date().toISOString().slice(0, 10)}
          tasks={board.tasks.map((task) => ({
            ...task,
            createdAt: task.createdAt.toISOString(),
            updatedAt: task.updatedAt.toISOString(),
            archivedAt: task.archivedAt?.toISOString() ?? null,
          }))}
        />
      ) : null}
      {tab === "overview" ? (
        <>
          <RecordSection title="Purpose">
            <p className="team-purpose">
              {record.description || "No vertical purpose has been added yet."}
            </p>
            <p className="report-note">
              Manually maintained vertical information.
              {record.slug === "education"
                ? " Education is the team of internal instructors and teaching assistants, not enrolled students."
                : ""}
            </p>
          </RecordSection>
          <RecordSection title="Vertical leads">
            {leads.length ? (
              <div className="team-leads">
                {leads.map((person) => (
                  <div className="person-cell" key={person.id}>
                    <Avatar name={person.name} />
                    <span>
                      <strong>{person.name}</strong>
                      <small>Vertical lead</small>
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <p className="relationship-empty">No vertical lead has been assigned.</p>
            )}
          </RecordSection>
        </>
      ) : null}
      {tab === "members" ? (
        <RecordSection
          title="Members"
          action={
            canManage ? (
              <Link href={`/admin/access?team=${teamId}`}>Manage access in Admin</Link>
            ) : undefined
          }
        >
          <WorkspaceDirectory
            label="Vertical members"
            columns={
              canManage
                ? ["Member", "Role", "Joined (UTC)", "Actions"]
                : ["Member", "Role", "Joined (UTC)"]
            }
            rows={people.map((person) => ({
              id: person.id,
              search: `${person.name} ${person.role}`,
              cells: [
                <span className="person-cell" key="name">
                  <Avatar name={person.name} />
                  <strong>{person.name}</strong>
                </span>,
                <Badge key="role">{label(person.role)}</Badge>,
                date(person.joinedAt),
                ...(canManage
                  ? [
                      <MembershipControl
                        key="access"
                        teamId={teamId}
                        teamName={record.name}
                        memberId={person.id}
                        memberName={person.name}
                        initialRole={person.role}
                      />,
                    ]
                  : []),
              ],
              sort: [person.name, person.role, person.joinedAt.toISOString()],
            }))}
          />
          {canManage ? (
            <AddTeamMember
              teamId={teamId}
              teamName={record.name}
              candidates={candidates.filter(
                (candidate) => !people.some((person) => person.id === candidate.id),
              )}
            />
          ) : null}
        </RecordSection>
      ) : null}
      {tab === "related" ? (
        <RecordSection title="Related records">
          {related.length ? (
            <ul className="relationship-records">
              {related.map((item) => (
                <li key={`${item.kind}:${item.id}`}>
                  <Link className="relationship-followup" href={item.href}>
                    <strong>{item.name}</strong>
                    <Badge>{item.kind}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="relationship-empty">No linked records are available in your scope.</p>
          )}
          <p className="report-note">
            Only records linked to this vertical and available to you appear here.
          </p>
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
