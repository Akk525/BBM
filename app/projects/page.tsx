import { MilestoneProgress } from "@/app/components/blocks";
import { Avatar, Badge, PageHeader } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { ProjectForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canCreateProject, getTeamRole } from "@/lib/authz/policy";
import { date, label } from "@/lib/workspace/presentation";
import { listMilestoneProgress } from "@/lib/workspace/project-execution";
import { listProjects, listTeams } from "@/lib/workspace/service";
export default async function ProjectsPage() {
  const p = await requirePagePrincipal();
  const [projects, teams, progress] = await Promise.all([
    listProjects(p.memberId),
    listTeams(p.memberId),
    listMilestoneProgress(p.memberId),
  ]);
  const done = (id: string) =>
    (progress.get(id) ?? []).filter((row) => row.status === "completed").length;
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
          description="Organization initiatives across verticals."
          action={createTeams.length ? <ProjectForm teams={createTeams} /> : undefined}
        />
        <WorkspaceDirectory
          label="Projects"
          defaultSort="-4"
          columns={["Project", "Verticals", "Status", "Lead", "Updated", "Milestones"]}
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
              label: "All verticals",
              options: [
                ...new Map(
                  projects
                    .flatMap((project) => project.verticals)
                    .map((vertical) => [vertical.id, { value: vertical.id, label: vertical.name }]),
                ).values(),
              ],
            },
          ]}
          rows={projects.map((record) => {
            return {
              id: record.id,
              href: `/projects/${record.id}`,
              search: `${record.name} ${record.description} ${record.verticals.map((vertical) => vertical.name).join(" ")}`,
              filters: {
                status: record.status,
                team: record.verticals.map((vertical) => vertical.id),
              },
              cells: [
                <span className="person-cell" key="name">
                  <Avatar name={record.name} />
                  <span>
                    <strong>{record.name}</strong>
                    <small>{label(record.type)}</small>
                  </span>
                </span>,
                record.verticals.map((vertical) => vertical.name).join(", ") || "Unassigned",
                <Badge key="status">{label(record.status)}</Badge>,
                record.leads || "Unassigned",
                date(record.updatedAt),
                <MilestoneProgress key="blocks" milestones={progress.get(record.id) ?? []} />,
              ],
              sort: [
                record.name,
                record.teamName ?? "",
                record.status,
                record.leads,
                record.updatedAt.toISOString(),
                String(done(record.id)),
              ],
            };
          })}
        />
      </div>
    </main>
  );
}
