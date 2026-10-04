import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { CrmNotFoundError, getOrganizationDetail } from "@/lib/crm/service";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  createContactAction,
  createOpportunityAction,
  updateOpportunityStageAction,
} from "../actions";

const STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
] as const;

export default async function OrganizationPage({
  params,
}: {
  params: Promise<{ organizationId: string }>;
}) {
  const principal = await requirePagePrincipal();
  const { organizationId } = await params;
  if (!z.string().uuid().safeParse(organizationId).success) notFound();
  if (!(await authorizeCrm(principal.memberId, "read"))) notFound();

  let detail: Awaited<ReturnType<typeof getOrganizationDetail>>;
  try {
    detail = await getOrganizationDetail(principal.memberId, organizationId);
  } catch (error) {
    if (error instanceof CrmNotFoundError) notFound();
    throw error;
  }
  const canWrite = await authorizeCrm(principal.memberId, "write");
  const { organization, contacts, opportunities } = detail;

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
        <Link className="back-link" href="/crm">
          ← All organizations
        </Link>
        <div className="workspace-heading">
          <div>
            <p className="eyebrow">Organization</p>
            <h1>{organization.name}</h1>
            <p>{organization.description || "No description yet"}</p>
          </div>
          {organization.website ? (
            <a href={organization.website} target="_blank" rel="noopener noreferrer">
              Visit website ↗
            </a>
          ) : null}
        </div>

        <div className="crm-grid">
          <section className="crm-panel" aria-labelledby="opportunities-title">
            <h2 id="opportunities-title">Opportunities</h2>
            {opportunities.length === 0 ? (
              <p className="empty-copy">No opportunities yet.</p>
            ) : (
              <ul className="opportunity-list">
                {opportunities.map((item) => (
                  <li key={item.id}>
                    <div className="opportunity-heading">
                      <strong>{item.title}</strong>
                      <span className="stage-chip">{item.stage.replaceAll("_", " ")}</span>
                    </div>
                    <p>{item.description || item.kind.replaceAll("_", " ")}</p>
                    {item.nextFollowUp ? <small>Follow up {item.nextFollowUp}</small> : null}
                    {canWrite ? (
                      <form className="stage-form" action={updateOpportunityStageAction}>
                        <input type="hidden" name="opportunityId" value={item.id} />
                        <label>
                          Stage
                          <select name="stage" defaultValue={item.stage}>
                            {STAGES.map((stage) => (
                              <option key={stage} value={stage}>
                                {stage.replaceAll("_", " ")}
                              </option>
                            ))}
                          </select>
                        </label>
                        <button type="submit">Update</button>
                      </form>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {canWrite ? (
              <form className="crm-form section-form" action={createOpportunityAction}>
                <h3>Add opportunity</h3>
                <input type="hidden" name="organizationId" value={organization.id} />
                <label>
                  Title <input name="title" maxLength={160} required />
                </label>
                <label>
                  Kind
                  <select name="kind" defaultValue="collaboration">
                    <option value="sponsorship">Sponsorship</option>
                    <option value="collaboration">Collaboration</option>
                    <option value="workshop">Workshop</option>
                    <option value="grant">Grant</option>
                    <option value="technical_partnership">Technical partnership</option>
                    <option value="event">Event</option>
                  </select>
                </label>
                <label>
                  Next follow-up <input name="nextFollowUp" type="date" />
                </label>
                <label>
                  Description <textarea name="description" rows={3} maxLength={4000} />
                </label>
                <button className="primary-button" type="submit">
                  Add opportunity
                </button>
              </form>
            ) : null}
          </section>

          <section className="crm-panel" aria-labelledby="contacts-title">
            <h2 id="contacts-title">Contacts</h2>
            {contacts.length === 0 ? (
              <p className="empty-copy">No contacts yet.</p>
            ) : (
              <ul className="contact-list">
                {contacts.map((contact) => (
                  <li key={contact.personId}>
                    <strong>{contact.displayName}</strong>
                    {contact.title ? <span>{contact.title}</span> : null}
                    {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : null}
                  </li>
                ))}
              </ul>
            )}
            {canWrite ? (
              <form className="crm-form section-form" action={createContactAction}>
                <h3>Add contact</h3>
                <input type="hidden" name="organizationId" value={organization.id} />
                <label>
                  Name <input name="displayName" maxLength={160} required />
                </label>
                <label>
                  Title <input name="title" maxLength={160} />
                </label>
                <label>
                  Email <input name="email" type="email" maxLength={254} />
                </label>
                <button className="primary-button" type="submit">
                  Add contact
                </button>
              </form>
            ) : null}
          </section>
        </div>
      </div>
    </main>
  );
}
