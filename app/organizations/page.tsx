import { PageHeader, SectionTabs } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listCrmOwners, listOrganizations } from "@/lib/crm/service";
import { CreateOrganization } from "./create-organization";
import { OrganizationDirectory } from "./organization-directory";

export default async function CrmPage({
  searchParams,
}: { searchParams: Promise<{ view?: string }> }) {
  const principal = await requirePagePrincipal();
  if (!(await authorizeCrm(principal.memberId, "read")))
    return (
      <main className="workspace-shell">
        <section className="workspace-empty">
          <h1>Relationships access is limited</h1>
          <p>Ask an administrator for access to the Operations / Partnerships team.</p>
        </section>
      </main>
    );
  const archived = (await searchParams).view === "archived";
  const [records, owners, canWrite] = await Promise.all([
    listOrganizations(principal.memberId, archived),
    listCrmOwners(principal.memberId),
    authorizeCrm(principal.memberId, "write"),
  ]);
  return (
    <main className="workspace-shell relationships-page">
      <div className="workspace-content">
        <PageHeader
          title="Relationships"
          description="Organizations, contacts and opportunities across BoilerBlockchain."
          action={canWrite && !archived ? <CreateOrganization /> : undefined}
        />
        <SectionTabs
          label="Relationship views"
          tabs={[
            { label: "Organizations", href: "/organizations", active: !archived },
            { label: "Pipeline", href: "/deals", active: false },
            { label: "Archived", href: "/organizations?view=archived", active: archived },
          ]}
        />
        <OrganizationDirectory
          records={records.map(
            ({ id, name, description, website, relationshipOwnerId, createdAt }) => ({
              id,
              name,
              description,
              website,
              relationshipOwnerId,
              createdAt: createdAt.toISOString(),
            }),
          )}
          owners={owners.map(({ id, displayName }) => ({ id, displayName }))}
          archived={archived}
        />
      </div>
    </main>
  );
}
