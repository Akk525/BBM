import { Avatar, Badge, PageHeader } from "@/app/components/ui";
import { WorkspaceDirectory } from "@/app/components/workspace-directory";
import { DocumentForm } from "@/app/components/workspace-forms";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { date, label } from "@/lib/workspace/presentation";
import { listDocuments, listTeams, listWritableTeams } from "@/lib/workspace/service";
export default async function DocumentsPage() {
  const p = await requirePagePrincipal();
  const [documents, teams, writable] = await Promise.all([
    listDocuments(p.memberId),
    listTeams(p.memberId),
    listWritableTeams(p.memberId),
  ]);
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Documents"
          description="Key resources, proposals and organizational documentation."
          action={writable.length ? <DocumentForm teams={writable} /> : undefined}
        />
        <WorkspaceDirectory
          label="Documents"
          defaultSort="-3"
          columns={["Title", "Type", "Team", "Updated"]}
          filters={[
            {
              key: "type",
              label: "All types",
              options: ["spec", "brief", "deck", "proposal", "guide", "other"].map((value) => ({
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
          rows={documents.map(({ record, teamName }) => ({
            id: record.id,
            href: `/documents/${record.id}`,
            search: `${record.title} ${record.description} ${teamName}`,
            filters: { type: record.kind, team: record.teamId },
            cells: [
              <span className="person-cell" key="name">
                <Avatar name={record.title} />
                <span>
                  <strong>{record.title}</strong>
                  <small>{record.description || new URL(record.url).hostname}</small>
                </span>
              </span>,
              <Badge key="type">{label(record.kind)}</Badge>,
              teamName,
              date(record.updatedAt),
            ],
            sort: [record.title, record.kind, teamName, record.updatedAt.toISOString()],
          }))}
        />
      </div>
    </main>
  );
}
