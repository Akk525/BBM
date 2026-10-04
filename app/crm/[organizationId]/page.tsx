import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { CrmNotFoundError, getOrganizationDetail, listCrmActivity } from "@/lib/crm/service";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import {
  archiveContactAction,
  archiveOrganizationAction,
  createContactAction,
  createOpportunityAction,
  updateContactAction,
  updateOpportunityStageAction,
  updateOrganizationAction,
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
  const history = await listCrmActivity(principal.memberId, organizationId);
  const editable = canWrite && !organization.archivedAt;
  const activeContacts = contacts.filter((contact) => !contact.archivedAt);
  const archivedContacts = contacts.filter((contact) => contact.archivedAt);
  const activeOpportunities = opportunities.filter((item) => !item.archivedAt);
  const archivedOpportunities = opportunities.filter((item) => item.archivedAt);

  return (
    <main className="workspace-shell">
      <header className="workspace-topbar">
        <Link className="wordmark" href="/">
          BoilerBlockchain
        </Link>
        <nav aria-label="Workspace">
          <Link href="/crm">CRM</Link>
          <Link href="/crm/pipeline">Pipeline</Link>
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
          {organization.archivedAt ? <span className="stage-chip">Archived</span> : null}
          {organization.website ? (
            <a href={organization.website} target="_blank" rel="noopener noreferrer">
              Visit website ↗
            </a>
          ) : null}
        </div>

        <div className="crm-grid">
          <section className="crm-panel" aria-labelledby="opportunities-title">
            <h2 id="opportunities-title">Opportunities</h2>
            {activeOpportunities.length === 0 ? (
              <p className="empty-copy">No opportunities yet.</p>
            ) : (
              <ul className="opportunity-list">
                {activeOpportunities.map((item) => (
                  <li key={item.id}>
                    <div className="opportunity-heading">
                      <Link href={`/crm/opportunities/${item.id}`}>
                        <strong>{item.title}</strong>
                      </Link>
                      <span className="stage-chip">{item.stage.replaceAll("_", " ")}</span>
                    </div>
                    <p>{item.description || item.kind.replaceAll("_", " ")}</p>
                    {item.nextFollowUp ? <small>Follow up {item.nextFollowUp}</small> : null}
                    {editable ? (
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
            {editable ? (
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
                <label>
                  Notes <textarea name="notes" rows={3} maxLength={4000} />
                </label>
                <button className="primary-button" type="submit">
                  Add opportunity
                </button>
              </form>
            ) : null}
          </section>

          <section className="crm-panel" aria-labelledby="contacts-title">
            <h2 id="contacts-title">Contacts</h2>
            {activeContacts.length === 0 ? (
              <p className="empty-copy">No contacts yet.</p>
            ) : (
              <ul className="contact-list">
                {activeContacts.map((contact) => (
                  <li key={contact.personId}>
                    <strong>{contact.displayName}</strong>
                    {contact.title ? <span>{contact.title}</span> : null}
                    {contact.email ? <a href={`mailto:${contact.email}`}>{contact.email}</a> : null}
                    {editable ? (
                      <details className="inline-edit">
                        <summary>Edit contact</summary>
                        <form className="crm-form" action={updateContactAction}>
                          <input type="hidden" name="contactId" value={contact.personId} />
                          <label>
                            Name{" "}
                            <input
                              name="displayName"
                              defaultValue={contact.displayName}
                              maxLength={160}
                              required
                            />
                          </label>
                          <label>
                            Title{" "}
                            <input
                              name="title"
                              defaultValue={contact.title ?? ""}
                              maxLength={160}
                            />
                          </label>
                          <label>
                            Email{" "}
                            <input
                              name="email"
                              type="email"
                              defaultValue={contact.email ?? ""}
                              maxLength={254}
                            />
                          </label>
                          <label>
                            Notes{" "}
                            <textarea
                              name="notes"
                              defaultValue={contact.notes}
                              rows={3}
                              maxLength={4000}
                            />
                          </label>
                          <button className="primary-button" type="submit">
                            Save contact
                          </button>
                        </form>
                        <form className="archive-inline" action={archiveContactAction}>
                          <input type="hidden" name="contactId" value={contact.personId} />
                          <button type="submit">Archive contact</button>
                        </form>
                      </details>
                    ) : contact.notes ? (
                      <span>{contact.notes}</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
            {editable ? (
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
                <label>
                  Notes <textarea name="notes" rows={3} maxLength={4000} />
                </label>
                <button className="primary-button" type="submit">
                  Add contact
                </button>
              </form>
            ) : null}
          </section>
        </div>
        {archivedOpportunities.length > 0 || archivedContacts.length > 0 ? (
          <section className="crm-panel crm-history-panel">
            <h2>Archived records</h2>
            <ul className="record-list">
              {archivedOpportunities.map((item) => (
                <li key={item.id}>
                  <Link className="record-row" href={`/crm/opportunities/${item.id}`}>
                    <span>
                      <strong>{item.title}</strong>
                      <small>Opportunity</small>
                    </span>
                  </Link>
                </li>
              ))}
              {archivedContacts.map((contact) => (
                <li className="record-row" key={contact.personId}>
                  <span>
                    <strong>{contact.displayName}</strong>
                    <small>Contact</small>
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
        <div className="crm-grid crm-below-grid">
          <section className="crm-panel">
            <h2>Organization details</h2>
            {editable ? (
              <form className="crm-form" action={updateOrganizationAction}>
                <input type="hidden" name="organizationId" value={organization.id} />
                <label>
                  Name{" "}
                  <input name="name" defaultValue={organization.name} maxLength={160} required />
                </label>
                <label>
                  Website{" "}
                  <input name="website" type="url" defaultValue={organization.website ?? ""} />
                </label>
                <label>
                  Description{" "}
                  <textarea
                    name="description"
                    rows={4}
                    maxLength={4000}
                    defaultValue={organization.description}
                  />
                </label>
                <button className="primary-button" type="submit">
                  Save organization
                </button>
              </form>
            ) : (
              <p className="empty-copy">{organization.website ?? "No website"}</p>
            )}
            {editable ? (
              <details className="archive-control">
                <summary>Archive organization</summary>
                <p>
                  The organization and its opportunities leave active lists but remain readable in
                  history.
                </p>
                <form action={archiveOrganizationAction}>
                  <input type="hidden" name="organizationId" value={organization.id} />
                  <button className="danger-button" type="submit">
                    Archive organization
                  </button>
                </form>
              </details>
            ) : null}
          </section>
          <section className="crm-panel">
            <h2>Activity</h2>
            {history.length === 0 ? (
              <p className="empty-copy">No activity yet.</p>
            ) : (
              <ol className="activity-list">
                {history.map((entry) => (
                  <li key={entry.id}>
                    <strong>{entry.actorName}</strong> {entry.verb}{" "}
                    {entry.subjectType.replaceAll("_", " ")}
                    {entry.payload.fields?.length ? (
                      <span> · {entry.payload.fields.join(", ")}</span>
                    ) : null}
                    <time dateTime={entry.occurredAt.toISOString()}>
                      {entry.occurredAt.toLocaleDateString("en-US")}
                    </time>
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </main>
  );
}
