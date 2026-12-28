import { OrganizationForm } from "@/app/components/crm-forms";
import { PageHeader, SectionTabs } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listCrmOwners, listOrganizations } from "@/lib/crm/service";
import { notFound } from "next/navigation";
import { OrganizationDirectory } from "./organization-directory";

export default async function CrmPage({
  searchParams,
}: { searchParams: Promise<{ view?: string }> }) {
  const principal = await requirePagePrincipal();
  if (!(await authorizeCrm(principal.memberId, "read"))) notFound();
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
          title="Organizations"
          description="Partners, their contacts and the deals in progress."
          action={canWrite && !archived ? <OrganizationForm /> : undefined}
        />
        <SectionTabs
          label="Organization views"
          tabs={[
            { label: "Active", href: "/organizations", active: !archived },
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
