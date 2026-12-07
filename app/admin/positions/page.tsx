import { AdministrationNav } from "@/app/admin/teams/administration-nav";
import { ArchivePositionForm, PositionForm } from "@/app/components/progression-forms";
import { Badge, EmptyState, PageHeader, ScrollRegion } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageProgression } from "@/lib/authz/progression";
import { getProgressionChoices, listPositions } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function AdminPositionsPage() {
  const p = await requirePagePrincipal();
  if (!canManageProgression(p)) notFound();
  const [{ positions }, choices] = await Promise.all([
    recordOr404(() => listPositions(p.memberId)),
    recordOr404(() => getProgressionChoices(p.memberId)),
  ]);
  return (
    <main className="workspace-shell administration">
      <div className="workspace-content">
        <PageHeader
          title="Administration"
          description="Manage members, vertical assignments and access across BoilerBlockchain."
        />
        <AdministrationNav view="positions" />
        <div className="admin-section-heading">
          <h2>Positions</h2>
          <PositionForm teams={choices.teams} />
        </div>
        {positions.length ? (
          <section className="data-panel" aria-label="Position catalog">
            <ScrollRegion label="Position catalog">
              <table className="data-table directory-table">
                <caption className="sr-only">Position catalog</caption>
                <thead>
                  <tr>
                    <th scope="col">Position</th>
                    <th scope="col">Vertical</th>
                    <th scope="col">Seats</th>
                    <th scope="col">Current holders</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">
                        <Link href={`/members/positions/${entry.id}`}>
                          <strong>{entry.title}</strong>
                        </Link>
                        {entry.archived ? <Badge tone="warning">Archived</Badge> : null}
                      </th>
                      <td data-label="Vertical">{entry.teamName ?? "Organization-wide"}</td>
                      <td data-label="Seats">{entry.seatLimit ?? "Unlimited"}</td>
                      <td data-label="Current holders">{entry.currentHolders.length}</td>
                      <td data-label="Actions">
                        {entry.archived ? null : (
                          <span className="history-actions">
                            <PositionForm teams={choices.teams} record={entry} />
                            <ArchivePositionForm id={entry.id} title={entry.title} />
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </section>
        ) : (
          <EmptyState
            title="No positions yet"
            description="Create the first position in the catalog."
            subject="member"
          />
        )}
      </div>
    </main>
  );
}
