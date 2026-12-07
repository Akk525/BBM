import { AdministrationNav } from "@/app/admin/teams/administration-nav";
import { ArchiveMemberForm } from "@/app/components/progression-forms";
import { Badge, EmptyState, PageHeader, ScrollRegion } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageAccounts } from "@/lib/authz/progression";
import { getAccessReview } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function AccessReviewPage() {
  const p = await requirePagePrincipal();
  if (!canManageAccounts(p)) notFound();
  const rows = await recordOr404(() => getAccessReview(p.memberId));
  return (
    <main className="workspace-shell administration">
      <div className="workspace-content">
        <PageHeader
          title="Administration"
          description="Manage members, vertical assignments and access across BoilerBlockchain."
        />
        <AdministrationNav view="access-review" />
        <div className="admin-section-heading">
          <h2>Access review</h2>
          <span>{rows.length} to review</span>
        </div>
        <p className="admin-access-note">
          Accounts that are still active while the member's latest lifecycle stage is inactive or
          alumni. Nothing changes automatically: review each account and archive it only when
          appropriate.
        </p>
        {rows.length ? (
          <section className="data-panel" aria-label="Accounts to review">
            <ScrollRegion label="Accounts to review">
              <table className="data-table directory-table">
                <caption className="sr-only">
                  Active accounts with an inactive or alumni lifecycle stage
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Lifecycle stage</th>
                    <th scope="col">Organization permission</th>
                    <th scope="col">
                      <span className="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={row.id}>
                      <th scope="row">
                        <Link href={`/members/${row.id}`}>
                          <strong>{row.displayName}</strong>
                        </Link>
                      </th>
                      <td data-label="Lifecycle stage">
                        <Badge tone="warning">
                          {row.stage === "alumni" ? "Alumni" : "Inactive"}
                        </Badge>
                      </td>
                      <td data-label="Organization permission">
                        <Badge>{row.orgPermission}</Badge>
                      </td>
                      <td data-label="Actions">
                        <ArchiveMemberForm memberId={row.id} name={row.displayName} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          </section>
        ) : (
          <EmptyState
            title="Nothing to review"
            description="No active accounts have an inactive or alumni stage."
            subject="member"
          />
        )}
      </div>
    </main>
  );
}
