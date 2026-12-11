import { PageHeader } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import { notFound } from "next/navigation";
import { AdministrationNav } from "./administration-nav";
import { TeamAccessTable } from "./team-access-table";

export default async function TeamAccessPage({
  searchParams,
}: {
  searchParams?: Promise<{ team?: string }>;
}) {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();
  const { members, teams, memberships } = await listTeamAccess(principal.memberId);
  const params = await searchParams;
  const activeIds = new Set(members.map((member) => member.id));
  const assignments = memberships.filter((entry) => activeIds.has(entry.memberId));
  return (
    <main className="workspace-shell administration">
      <div className="workspace-content">
        <PageHeader
          title="Access"
          description="Grant vertical access and roles. Organization permissions are shown for reference."
        />
        <AdministrationNav view="access" />
        <TeamAccessTable
          key={params?.team ?? "all"}
          initialTeam={teams.some((team) => team.id === params?.team) ? params?.team : undefined}
          members={members}
          teams={teams}
          memberships={assignments}
        />
        <aside className="admin-access-note" aria-label="Authorization policy">
          <h3>Authorization</h3>
          <p>Select a member to add a vertical assignment or change a role.</p>
          <p>
            Only organization administrators can change vertical assignments. A vertical role is
            either Member or Lead. Organization permissions are shown in the member directory and
            are not changed here.
          </p>
          <p>
            Operations / Partnerships membership grants relationship read access; its Lead role also
            grants write access. Vertical membership does not grant access to restricted projects.
          </p>
        </aside>
      </div>
    </main>
  );
}
