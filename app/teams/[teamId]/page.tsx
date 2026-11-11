import { Avatar, Badge } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { TeamForm } from "@/app/components/workspace-forms";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { recordOr404 } from "@/lib/workspace/page";
import { date, label } from "@/lib/workspace/presentation";
import { getTeam, listProjects } from "@/lib/workspace/service";
import Link from "next/link";
export default async function TeamPage({ params }: { params: Promise<{ teamId: string }> }) {
  const p = await requirePagePrincipal();
  const { teamId } = await params;
  const { record, people } = await recordOr404(() => getTeam(p.memberId, teamId));
  const projects = (await listProjects(p.memberId)).filter((item) => item.teamId === teamId);
  return (
    <WorkspaceRecord
      title={record.name}
      description={record.description || "Team members and projects."}
      backHref="/teams"
      backLabel="Teams"
      action={p.orgPermission === "administrator" ? <TeamForm record={record} /> : undefined}
      properties={[
        { label: "Members", value: people.length },
        { label: "Projects", value: projects.length },
        { label: "Created", value: date(record.createdAt) },
      ]}
    >
      <RecordSection
        title="Members"
        action={
          p.orgPermission === "administrator" ? (
            <Link href="/admin/teams">Manage team access</Link>
          ) : undefined
        }
      >
        <WorkspaceDirectory
          label="Team members"
          columns={["Member", "Role", "Joined"]}
          rows={people.map((person) => ({
            id: person.id,
            search: person.name,
            cells: [
              <span className="person-cell" key="name">
                <Avatar name={person.name} />
                <strong>{person.name}</strong>
              </span>,
              <Badge key="role">{label(person.role)}</Badge>,
              date(person.joinedAt),
            ],
            sort: [person.name, person.role, person.joinedAt.toISOString()],
          }))}
        />
      </RecordSection>
      <RecordSection title="Projects">
        {projects.length ? (
          <ul className="relationship-records">
            {projects.map((item) => (
              <li key={item.id}>
                <Link className="relationship-followup" href={`/projects/${item.id}`}>
                  <span>
                    <strong>{item.name}</strong>
                    <small>{item.description || label(item.type)}</small>
                  </span>
                  <Badge>{label(item.status)}</Badge>
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <p className="relationship-empty">No projects available in your scope.</p>
        )}
      </RecordSection>
    </WorkspaceRecord>
  );
}
