import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm, canManageMembers } from "@/lib/authz/policy";
import Link from "next/link";

export default async function Home() {
  const principal = await requirePagePrincipal();
  const hasCrmAccess = await authorizeCrm(principal.memberId, "read");

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="wordmark" href="/">
          BoilerBlockchain
        </Link>
        <nav aria-label="Workspace">
          {canManageMembers(principal) ? <Link href="/admin/teams">Team access</Link> : null}
          <Link href="/settings">Settings</Link>
        </nav>
      </header>
      <div className="workspace-content">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">BUM workspace</p>
            <h1>Home</h1>
            <p>Your organizational work starts here.</p>
          </div>
        </div>
        {hasCrmAccess ? (
          <Link className="workspace-card" href="/crm">
            <span className="eyebrow">Operations / Partnerships</span>
            <strong>CRM</strong>
            <span>Organizations, contacts, and opportunities ↗</span>
          </Link>
        ) : (
          <p className="empty-copy">Your team workspaces will appear here as they are enabled.</p>
        )}
        {canManageMembers(principal) ? (
          <Link className="workspace-card admin-workspace-card" href="/admin/teams">
            <span className="eyebrow">Administration</span>
            <strong>Team access</strong>
            <span>Grant and manage team roles ↗</span>
          </Link>
        ) : null}
      </div>
    </main>
  );
}
