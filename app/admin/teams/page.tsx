import { PageHeader, SectionTabs } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import { notFound } from "next/navigation";
import { TeamAccessTable } from "./team-access-table";

export default async function TeamAccessPage() {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();
  const { members, teams, memberships } = await listTeamAccess(principal.memberId);
  const activeIds = new Set(members.map((member) => member.id));
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Administration"
          description="Manage members and their team assignments."
        />
        <SectionTabs
          label="Administration views"
          tabs={[
            { label: "Members", href: "/admin/teams", active: true, count: members.length },
            { label: "Membership report", href: "/admin/teams/report", active: false },
          ]}
        />
        <TeamAccessTable
          members={members}
          teams={teams}
          memberships={memberships.filter((entry) => activeIds.has(entry.memberId))}
        />
      </div>
    </main>
  );
}
