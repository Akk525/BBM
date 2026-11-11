import { Avatar, PageHeader } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { TeamForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { date } from "@/lib/workspace/presentation";
import { getTeam, listProjects, listTeams } from "@/lib/workspace/service";
export default async function TeamsPage() {
  const p = await requirePagePrincipal();
  const [teams, projects] = await Promise.all([listTeams(p.memberId), listProjects(p.memberId)]);
  const details = await Promise.all(teams.map((record) => getTeam(p.memberId, record.id)));
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Teams"
          description="Organization teams, members and active initiatives."
          action={p.orgPermission === "administrator" ? <TeamForm /> : undefined}
        />
        <WorkspaceDirectory
          label="Teams"
          columns={["Team", "Members", "Projects", "Lead", "Added"]}
          rows={details.map(({ record, people }) => {
            const leads = people
              .filter((person) => person.role === "lead")
              .map((person) => person.name)
              .join(", ");
            const count = projects.filter((project) => project.teamId === record.id).length;
            return {
              id: record.id,
              href: `/teams/${record.id}`,
              search: `${record.name} ${record.description} ${leads}`,
              cells: [
                <span className="person-cell" key="name">
                  <Avatar name={record.name} />
                  <span>
                    <strong>{record.name}</strong>
                    <small>{record.description || "No focus specified"}</small>
                  </span>
                </span>,
                people.length,
                count,
                leads || "Unassigned",
                date(record.createdAt),
              ],
              sort: [
                record.name,
                String(people.length),
                String(count),
                leads,
                record.createdAt.toISOString(),
              ],
            };
          })}
        />
      </div>
    </main>
  );
}
