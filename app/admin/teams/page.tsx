import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { listTeamAccess } from "@/lib/authz/team-admin";
import Link from "next/link";
import { notFound } from "next/navigation";

export default async function TeamAccessPage() {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();

  const { members, teams, memberships } = await listTeamAccess(principal.memberId);
  const roles = new Map(
    memberships.map((membership) => [
      `${membership.memberId}:${membership.teamId}`,
      membership.role,
    ]),
  );

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="wordmark" href="/">
          BoilerBlockchain
        </Link>
        <nav aria-label="Workspace">
          <Link href="/crm">CRM</Link>
          <Link href="/settings">Settings</Link>
        </nav>
      </header>
      <div className="workspace-content">
        <Link className="back-link" href="/">
          ← Home
        </Link>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Administration</p>
            <h1>Team access</h1>
            <p>Grant the Operations team access to CRM records, or manage other team roles.</p>
          </div>
          <span className="record-count">{members.length} active members</span>
        </div>

        {members.length === 0 ? (
          <p className="empty-copy">No active members yet.</p>
        ) : (
          <div className="team-access-list">
            {members.map((member) => (
              <section className="crm-panel team-access-card" key={member.id}>
                <div className="team-access-heading">
                  <div>
                    <h2>{member.displayName}</h2>
                    <p>{member.orgPermission}</p>
                  </div>
                  <span className="member-id">{member.id}</span>
                </div>
                <div className="team-access-grid">
                  {teams.map((team) => {
                    const role = roles.get(`${member.id}:${team.id}`) ?? "none";
                    return (
                      <form
                        className="team-access-form"
                        action="/api/admin/team-memberships"
                        method="post"
                        key={team.id}
                      >
                        <input type="hidden" name="memberId" value={member.id} />
                        <input type="hidden" name="teamId" value={team.id} />
                        <label>
                          {team.name}
                          <select name="role" defaultValue={role}>
                            <option value="none">No access</option>
                            <option value="member">Member</option>
                            <option value="lead">Lead</option>
                          </select>
                        </label>
                        <button type="submit">Save</button>
                      </form>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )}
      </div>
    </main>
  );
}
