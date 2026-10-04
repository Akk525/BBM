import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { listOrganizations } from "@/lib/crm/service";
import Link from "next/link";
import { createOrganizationAction } from "./actions";

export default async function CrmPage() {
  const principal = await requirePagePrincipal();
  const canRead = await authorizeCrm(principal.memberId, "read");
  if (!canRead) {
    return (
      <main className="workspace-shell">
        <header className="workspace-topbar">
          <Link className="wordmark" href="/">
            BoilerBlockchain
          </Link>
          <Link href="/settings">Settings</Link>
        </header>
        <section className="workspace-empty">
          <p className="eyebrow">Partnerships</p>
          <h1>CRM access is limited to the Operations / Partnerships team.</h1>
          <p>Ask an administrator to add you to the team if you work on partner relationships.</p>
        </section>
      </main>
    );
  }

  const organizations = await listOrganizations(principal.memberId);
  const canWrite = await authorizeCrm(principal.memberId, "write");
  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="wordmark" href="/">
          BoilerBlockchain
        </Link>
        <nav aria-label="Workspace">
          <Link aria-current="page" href="/crm">
            CRM
          </Link>
          <Link href="/settings">Settings</Link>
        </nav>
      </header>
      <div className="workspace-content">
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Operations / Partnerships</p>
            <h1>Relationships</h1>
            <p>Organizations and opportunities in one place.</p>
          </div>
          <span className="record-count">{organizations.length} organizations</span>
        </div>

        <div className="crm-grid">
          <section className="crm-panel" aria-labelledby="organizations-title">
            <h2 id="organizations-title">Organizations</h2>
            {organizations.length === 0 ? (
              <p className="empty-copy">
                No organizations yet. Add the first relationship to begin.
              </p>
            ) : (
              <ul className="record-list">
                {organizations.map((record) => (
                  <li key={record.id}>
                    <Link className="record-row" href={`/crm/${record.id}`}>
                      <span>
                        <strong>{record.name}</strong>
                        <small>{record.description || "No description yet"}</small>
                      </span>
                      <span aria-hidden="true">↗</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>

          {canWrite ? (
            <section className="crm-panel" aria-labelledby="create-organization-title">
              <h2 id="create-organization-title">Add organization</h2>
              <form className="crm-form" action={createOrganizationAction}>
                <label>
                  Name <input name="name" maxLength={160} required />
                </label>
                <label>
                  Website <input name="website" type="url" placeholder="https://" />
                </label>
                <label>
                  Description <textarea name="description" rows={4} maxLength={4000} />
                </label>
                <button className="primary-button" type="submit">
                  Create organization
                </button>
              </form>
            </section>
          ) : (
            <aside className="crm-panel crm-note">
              <h2>Read access</h2>
              <p>Operations team leads can add and update CRM records.</p>
            </aside>
          )}
        </div>
      </div>
    </main>
  );
}
