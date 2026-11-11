import { Avatar, Badge, PageHeader } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { ProjectForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canCreateProject, getTeamRole } from "@/lib/authz/policy";
import { date, label } from "@/lib/workspace/presentation";
import { listProjects, listTeams } from "@/lib/workspace/service";
export default async function ProjectsPage() {
  const p = await requirePagePrincipal();
  const [projects, teams] = await Promise.all([listProjects(p.memberId), listTeams(p.memberId)]);
  const createTeams = (
    await Promise.all(
      teams.map(async (team) => ({
        team,
        allowed: canCreateProject(p, await getTeamRole(p.memberId, team.id)),
      })),
    )
  )
    .filter((row) => row.allowed)
    .map((row) => row.team);
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Projects"
          description="Organization initiatives across teams."
          action={createTeams.length ? <ProjectForm teams={createTeams} /> : undefined}
        />
        <WorkspaceDirectory
          label="Projects"
          defaultSort="-4"
          columns={["Project", "Team", "Status", "Lead", "Updated"]}
          filters={[
            {
              key: "status",
              label: "All statuses",
              options: ["active", "paused", "completed"].map((value) => ({
                value,
                label: label(value),
              })),
            },
            {
              key: "team",
              label: "All teams",
              options: teams.map((team) => ({ value: team.id, label: team.name })),
            },
          ]}
          rows={projects.map((record) => {
            return {
              id: record.id,
              href: `/projects/${record.id}`,
              search: `${record.name} ${record.description} ${record.teamName ?? ""}`,
              filters: { status: record.status, team: record.teamId ?? "" },
              cells: [
                <span className="person-cell" key="name">
                  <Avatar name={record.name} />
                  <span>
                    <strong>{record.name}</strong>
                    <small>{label(record.type)}</small>
                  </span>
                </span>,
                record.teamName ?? "Unassigned",
                <Badge key="status">{label(record.status)}</Badge>,
                record.leads || "Unassigned",
                date(record.updatedAt),
              ],
              sort: [
                record.name,
                record.teamName ?? "",
                record.status,
                record.leads,
                record.updatedAt.toISOString(),
              ],
            };
          })}
        />
      </div>
    </main>
  );
}
