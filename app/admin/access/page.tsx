import { Badge, PageHeader, ScrollRegion } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AdministrationNav } from "./administration-nav";
import { TeamAccessTable } from "./team-access-table";

export default async function TeamAccessPage({
  searchParams,
}: {
  searchParams?: Promise<{ view?: string; team?: string }>;
}) {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();
  const { members, teams, memberships } = await listTeamAccess(principal.memberId);
  const params = await searchParams;
  const access = params?.view === "access";
  const activeIds = new Set(members.map((member) => member.id));
  const assignments = memberships.filter((entry) => activeIds.has(entry.memberId));
  return (
    <main className="workspace-shell administration">
      <div className="workspace-content">
        <PageHeader
          title="Administration"
          description="Manage members, vertical assignments and access across BoilerBlockchain."
        />
        <AdministrationNav view={access ? "access" : "members"} />
        {access ? (
          <>
            <div className="admin-section-heading">
              <h2>Verticals & Access</h2>
              <span>{teams.length} teams</span>
            </div>
            <section className="data-panel" aria-label="Existing teams and access">
              <ScrollRegion label="Vertical assignments">
                <table className="data-table directory-table admin-teams-table">
                  <caption className="sr-only">
                    Existing verticals, active memberships and vertical leads
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col">Vertical</th>
                      <th scope="col">Members</th>
                      <th scope="col">Vertical leads</th>
                      <th scope="col">
                        <span className="sr-only">Actions</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {teams.map((team) => {
                      const assigned = assignments.filter((entry) => entry.teamId === team.id);
                      const leads = members.filter((member) =>
                        assigned.some(
                          (entry) => entry.memberId === member.id && entry.role === "lead",
                        ),
                      );
                      return (
                        <tr key={team.id}>
                          <th scope="row">
                            <strong>{team.name}</strong>
                            {team.description ? (
                              <small className="admin-team-description">{team.description}</small>
                            ) : null}
                          </th>
                          <td data-label="Members">{assigned.length}</td>
                          <td data-label="Vertical leads">
                            {leads.length ? (
                              leads.map((member) => (
                                <Badge key={member.id}>{member.displayName}</Badge>
                              ))
                            ) : (
                              <span className="muted">No lead assigned</span>
                            )}
                          </td>
                          <td data-label="Assignments">
                            <Link className="row-action" href={`/admin/access?team=${team.id}`}>
                              View members
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </ScrollRegion>
              {!teams.length ? (
                <p className="admin-access-note">No verticals have been configured.</p>
              ) : null}
            </section>
            <aside className="admin-access-note" aria-label="Authorization policy">
              <h3>Authorization</h3>
              <p>
                To add a vertical assignment or change a role, select a member in the{" "}
                <Link href="/admin/access">member directory</Link>.
              </p>
              <p>
                Only organization administrators can change vertical assignments. A vertical role is
                either Member or Lead. Organization permissions are shown in the member directory
                and are not changed here.
              </p>
              <p>
                Operations / Partnerships membership grants relationship read access; its Lead role
                also grants write access. Vertical membership does not grant access to restricted
                projects.
              </p>
            </aside>
          </>
        ) : (
          <TeamAccessTable
            key={params?.team ?? "all"}
            initialTeam={teams.some((team) => team.id === params?.team) ? params?.team : undefined}
            members={members}
            teams={teams}
            memberships={assignments}
          />
        )}
      </div>
    </main>
  );
}
