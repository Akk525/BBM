import { Avatar, PageHeader } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { TeamForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { listTeamDirectory } from "@/lib/teams/service";
import { timestamp } from "@/lib/workspace/presentation";

export default async function TeamsPage() {
  const p = await requirePagePrincipal();
  const teams = await listTeamDirectory(p.memberId);
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Verticals"
          description="The people and focus behind BoilerBlockchain’s verticals."
          action={p.orgPermission === "administrator" ? <TeamForm /> : undefined}
        />
        <WorkspaceDirectory
          label="Verticals"
          columns={["Vertical", "Lead", "Members", "Vertical info updated (UTC)"]}
          filters={[
            {
              key: "membership",
              label: "All memberships",
              options: [
                { value: "mine", label: "My verticals" },
                { value: "other", label: "Other verticals" },
              ],
            },
          ]}
          rows={teams.map((record) => ({
            id: record.id,
            href: `/teams/${record.id}`,
            search: `${record.name} ${record.description} ${record.leads}`,
            filters: { membership: record.mine ? "mine" : "other" },
            cells: [
              <span className="person-cell" key="name">
                <Avatar name={record.name} />
                <span>
                  <strong>{record.name}</strong>
                  <small>{record.description || "No focus specified"}</small>
                </span>
              </span>,
              record.leads || <span className="muted">No lead assigned</span>,
              record.memberCount,
              <time key="updated" dateTime={record.updatedAt.toISOString()}>
                {timestamp(record.updatedAt)}
              </time>,
            ],
            sort: [
              record.name,
              record.leads,
              String(record.memberCount),
              record.updatedAt.toISOString(),
            ],
          }))}
        />
        <p className="report-note">
          Education members are internal instructors and teaching assistants. Vertical information
          is maintained manually.
        </p>
      </div>
    </main>
  );
}
