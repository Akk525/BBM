import { Badge, EmptyState, PageHeader, ScrollRegion } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { listPositions } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";

export default async function PositionsPage() {
  const p = await requirePagePrincipal();
  const { positions, canManage } = await recordOr404(() => listPositions(p.memberId));
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Positions"
          back={{ href: "/people", label: "People" }}
          description="Organizational positions and who holds them. Positions are titles, not permissions."
          action={
            canManage ? (
              <Link className="button button-secondary" href="/admin/positions">
                Manage positions
              </Link>
            ) : undefined
          }
        />
        {positions.length ? (
          <section className="data-panel" aria-label="Positions">
            <ScrollRegion label="Position list">
              <table className="data-table directory-table">
                <caption className="sr-only">Positions and current holders</caption>
                <thead>
                  <tr>
                    <th scope="col">Position</th>
                    <th scope="col">Vertical</th>
                    <th scope="col">Current holders</th>
                  </tr>
                </thead>
                <tbody>
                  {positions.map((entry) => (
                    <tr key={entry.id}>
                      <th scope="row">
                        <Link href={`/people/positions/${entry.id}`}>
                          <strong>{entry.title}</strong>
                        </Link>
                        {entry.archived ? <Badge tone="warning">Archived</Badge> : null}
                      </th>
                      <td data-label="Vertical">{entry.teamName ?? "Organization-wide"}</td>
                      <td data-label="Current holders">
                        {entry.currentHolders.length ? (
                          entry.currentHolders.map((holder) => (
                            <Link
                              key={holder.memberId}
                              className="badge-link"
                              href={`/people/${holder.memberId}`}
                            >
                              <Badge>{holder.displayName}</Badge>
                            </Link>
                          ))
                        ) : (
                          <span className="muted">Vacant</span>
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
            description="Administrators can add positions to the catalog."
            subject="member"
          />
        )}
      </div>
    </main>
  );
}
