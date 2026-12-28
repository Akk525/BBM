import {
  ArchiveForm,
  ContactForm,
  NewDealForm,
  OrganizationForm,
  StageForm,
} from "@/app/components/crm-forms";
import { CrmRelatedProjects } from "@/app/components/project-relationships";
import { Avatar, Badge, SectionTabs } from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import {
  CrmNotFoundError,
  getOrganizationDetail,
  listCrmActivity,
  listCrmOwners,
} from "@/lib/crm/service";
import { getCrmRelatedProjects } from "@/lib/workspace/project-crm";
import { ArrowLeftIcon, ArrowTopRightIcon, CalendarIcon, CubeIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

const SUBJECTS: Record<string, string> = { external_contact: "contact", opportunity: "deal" };

function dateLabel(value: Date | string) {
  return new Date(typeof value === "string" ? `${value}T00:00:00Z` : value).toLocaleDateString(
    "en-US",
    { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" },
  );
}

function activityFields(fields: string[] = []) {
  const labels: Record<string, string> = {
    displayName: "Name",
    relationshipOwnerId: "Owner",
    ownerId: "Owner",
    nextFollowUp: "Next follow-up",
    kind: "Type",
  };
  return fields
    .filter((field) => !["opportunityId", "organizationId", "contactId"].includes(field))
    .map((field) => labels[field] ?? field.replaceAll("_", " ").replace(/([a-z])([A-Z])/g, "$1 $2"))
    .join(", ");
}

export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams?: Promise<{ tab?: string; returnTo?: string }>;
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
  const [canWrite, history, owners] = await Promise.all([
    authorizeCrm(principal.memberId, "write"),
    listCrmActivity(principal.memberId, organizationId),
    listCrmOwners(principal.memberId),
  ]);
  const relatedProjects = await getCrmRelatedProjects(
    principal.memberId,
    "organization",
    organizationId,
  );
  const { organization, contacts, opportunities } = detail;
  const editable = canWrite && !organization.archivedAt;
  const activeContacts = contacts.filter((contact) => !contact.archivedAt);
  const activeOpportunities = opportunities.filter((item) => !item.archivedAt);
  const archivedContacts = contacts.filter((contact) => contact.archivedAt);
  const archivedOpportunities = opportunities.filter((item) => item.archivedAt);
  const query = await searchParams;
  const rawTab = query?.tab;
  const tab = rawTab && ["deals", "contacts", "activity"].includes(rawTab) ? rawTab : "overview";
  const path = `/organizations/${organization.id}`;
  const returnHref =
    query?.returnTo === "/organizations" || query?.returnTo?.startsWith("/organizations?")
      ? query.returnTo
      : organization.archivedAt
        ? "/organizations?view=archived"
        : "/organizations";
  const tabHref = (view = "overview") => {
    const tabQuery = new URLSearchParams();
    if (view !== "overview") tabQuery.set("tab", view);
    if (returnHref !== "/organizations") tabQuery.set("returnTo", returnHref);
    return `${path}${tabQuery.size ? `?${tabQuery}` : ""}`;
  };
  const ownerName = (id: string | null) =>
    owners.find((owner) => owner.id === id)?.displayName ??
    (id ? "Unavailable owner" : "Unassigned");
  const followUps = activeOpportunities
    .filter((item) => item.nextFollowUp && !["dormant", "closed"].includes(item.stage))
    .sort((a, b) => (a.nextFollowUp ?? "").localeCompare(b.nextFollowUp ?? ""));
  const today = new Date().toISOString().slice(0, 10);
  const safeWebsite =
    organization.website && /^https?:\/\//.test(organization.website) ? organization.website : null;
  const activityRows = (limit: number) => (
    <ol className="relationship-activity-list">
      {history.slice(0, limit).map((entry) => (
        <li key={entry.id}>
          <Avatar name={entry.actorName ?? "Member"} />
          <div>
            <p>
              <strong>{entry.actorName ?? "Member"}</strong> {entry.verb}{" "}
              {SUBJECTS[entry.subjectType] ?? entry.subjectType}
            </p>
            {activityFields(entry.payload.fields) ? (
              <small>{activityFields(entry.payload.fields)}</small>
            ) : null}
            <time dateTime={entry.occurredAt.toISOString()}>
              {entry.occurredAt.toLocaleString("en-US", {
                month: "short",
                day: "numeric",
                year: "numeric",
                hour: "numeric",
                minute: "2-digit",
                timeZone: "UTC",
              })}{" "}
              UTC
            </time>
          </div>
        </li>
      ))}
    </ol>
  );

  return (
    <main className="workspace-shell relationship-detail">
      <div className="workspace-content">
        <Link className="back-link" href={returnHref}>
          <ArrowLeftIcon aria-hidden="true" /> Organizations
        </Link>
        <div className="relationship-heading">
          <Avatar name={organization.name} />
          <div className="relationship-heading-copy">
            <div className="relationship-title-line">
              <h1>{organization.name}</h1>
              <Badge>{organization.archivedAt ? "Archived" : "Active"}</Badge>
            </div>
            <p>{organization.description || "No description provided."}</p>
          </div>
          {editable ? <OrganizationForm record={organization} /> : null}
        </div>
        <SectionTabs
          label="Organization sections"
          tabs={[
            { label: "Overview", href: tabHref(), active: tab === "overview" },
            {
              label: "Deals",
              href: tabHref("deals"),
              active: tab === "deals",
              count: activeOpportunities.length,
            },
            {
              label: "Contacts",
              href: tabHref("contacts"),
              active: tab === "contacts",
              count: activeContacts.length,
            },
            {
              label: "Activity",
              href: tabHref("activity"),
              active: tab === "activity",
              count: history.length,
            },
          ]}
        />
        <div className="relationship-layout">
          <div className="relationship-main">
            {tab === "overview" ? (
              <>
                <section className="relationship-section" aria-labelledby="about-heading">
                  <div className="relationship-section-heading">
                    <h2 id="about-heading">About</h2>
                  </div>
                  <p className="relationship-description">
                    {organization.description ||
                      "No description provided. Edit the organization to add context."}
                  </p>
                  {safeWebsite ? (
                    <a
                      className="website-link"
                      href={safeWebsite}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      {new URL(safeWebsite).hostname}
                      <ArrowTopRightIcon aria-hidden="true" />
                    </a>
                  ) : null}
                </section>
                <section className="relationship-section" aria-labelledby="followups-heading">
                  <div className="relationship-section-heading">
                    <h2 id="followups-heading">Follow-ups</h2>
                    <Link href={tabHref("deals")}>
                      View deals <ArrowTopRightIcon aria-hidden="true" />
                    </Link>
                  </div>
                  {followUps.length ? (
                    <ul className="relationship-records">
                      {followUps.map((item) => (
                        <li key={item.id}>
                          <Link className="relationship-followup" href={`/deals/${item.id}`}>
                            <span className="record-icon">
                              <CalendarIcon aria-hidden="true" />
                            </span>
                            <span>
                              <strong>{item.title}</strong>
                              <small>
                                {ownerName(item.ownerId)} · {item.stage.replaceAll("_", " ")}
                              </small>
                            </span>
                            <time
                              className={
                                (item.nextFollowUp ?? "") < today ? "followup-overdue" : undefined
                              }
                              dateTime={item.nextFollowUp ?? undefined}
                            >
                              {dateLabel(item.nextFollowUp ?? today)}
                              {(item.nextFollowUp ?? "") < today ? <small>Overdue</small> : null}
                            </time>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="relationship-empty">
                      No follow-ups scheduled. Dates set on deals appear here.
                    </p>
                  )}
                </section>
                <CrmRelatedProjects data={relatedProjects} />
                <section className="relationship-section" aria-labelledby="recent-activity-heading">
                  <div className="relationship-section-heading">
                    <h2 id="recent-activity-heading">Recent activity</h2>
                    <Link href={tabHref("activity")}>
                      View all <ArrowTopRightIcon aria-hidden="true" />
                    </Link>
                  </div>
                  {history.length ? (
                    activityRows(3)
                  ) : (
                    <p className="relationship-empty">No activity recorded yet.</p>
                  )}
                </section>
              </>
            ) : null}
            {tab === "deals" ? (
              <section className="relationship-section" aria-labelledby="opportunities-heading">
                <div className="relationship-section-heading">
                  <h2 id="opportunities-heading">Deals</h2>
                  {editable ? <NewDealForm organizationId={organization.id} /> : null}
                </div>
                {activeOpportunities.length ? (
                  <ul className="relationship-records">
                    {activeOpportunities.map((item) => (
                      <li className="relationship-opportunity" key={item.id}>
                        <Link className="relationship-opportunity-link" href={`/deals/${item.id}`}>
                          <span className="record-icon">
                            <CubeIcon aria-hidden="true" />
                          </span>
                          <span className="relationship-opportunity-copy">
                            <strong>{item.title}</strong>
                            <small>{item.description || item.kind.replaceAll("_", " ")}</small>
                            <small>
                              {ownerName(item.ownerId)}
                              {item.nextFollowUp
                                ? ` · Follow up ${dateLabel(item.nextFollowUp)}`
                                : " · No follow-up scheduled"}
                            </small>
                          </span>
                          <Badge>{item.stage.replaceAll("_", " ")}</Badge>
                        </Link>
                        {editable ? (
                          <div className="record-inline-action">
                            <StageForm record={item} />
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="relationship-empty">
                    No deals yet.
                    {editable
                      ? " Add a deal to track work with this organization."
                      : " Deals added by authorized members appear here."}
                  </p>
                )}
                {archivedOpportunities.length ? (
                  <details className="relationship-archived">
                    <summary>Archived deals ({archivedOpportunities.length})</summary>
                    <ul className="relationship-records">
                      {archivedOpportunities.map((item) => (
                        <li key={item.id}>
                          <Link className="relationship-followup" href={`/deals/${item.id}`}>
                            <span>
                              <strong>{item.title}</strong>
                              <small>Archived deal</small>
                            </span>
                            <ArrowTopRightIcon aria-hidden="true" />
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            ) : null}
            {tab === "contacts" ? (
              <section className="relationship-section" aria-labelledby="contacts-heading">
                <div className="relationship-section-heading">
                  <h2 id="contacts-heading">Contacts</h2>
                  {editable ? <ContactForm organizationId={organization.id} /> : null}
                </div>
                {activeContacts.length ? (
                  <ul className="relationship-records">
                    {activeContacts.map((contact) => (
                      <li className="relationship-contact" key={contact.personId}>
                        <Avatar name={contact.displayName} />
                        <div className="relationship-contact-copy">
                          <strong>{contact.displayName}</strong>
                          {contact.title ? <small>{contact.title}</small> : null}
                          {contact.email ? (
                            <a href={`mailto:${contact.email}`}>{contact.email}</a>
                          ) : null}
                          {contact.notes ? <p>{contact.notes}</p> : null}
                        </div>
                        {editable ? (
                          <div className="row-actions">
                            <ContactForm record={contact} />
                            <ArchiveForm
                              kind="contact"
                              id={contact.personId}
                              name={contact.displayName}
                            />
                          </div>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="relationship-empty">
                    No contacts yet.
                    {editable
                      ? " Add a contact for this organization."
                      : " Contact records added by authorized members appear here."}
                  </p>
                )}
                {archivedContacts.length ? (
                  <details className="relationship-archived">
                    <summary>Archived contacts ({archivedContacts.length})</summary>
                    <ul className="relationship-records">
                      {archivedContacts.map((contact) => (
                        <li className="relationship-contact" key={contact.personId}>
                          <span>
                            <strong>{contact.displayName}</strong>
                            <small>Archived contact</small>
                          </span>
                        </li>
                      ))}
                    </ul>
                  </details>
                ) : null}
              </section>
            ) : null}
            {tab === "activity" ? (
              <section className="relationship-section" aria-labelledby="activity-heading">
                <div className="relationship-section-heading">
                  <h2 id="activity-heading">Activity</h2>
                  <span className="muted">Latest {history.length} entries</span>
                </div>
                {history.length ? (
                  activityRows(30)
                ) : (
                  <p className="relationship-empty">No activity recorded yet.</p>
                )}
              </section>
            ) : null}
          </div>
          <aside className="relationship-properties" aria-labelledby="properties-heading">
            <h2 id="properties-heading">Properties</h2>
            <dl>
              <div>
                <dt>Owner</dt>
                <dd>
                  <span className="owner-cell">
                    <Avatar name={ownerName(organization.relationshipOwnerId)} />
                    {ownerName(organization.relationshipOwnerId)}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Status</dt>
                <dd>
                  <Badge>{organization.archivedAt ? "Archived" : "Active"}</Badge>
                </dd>
              </div>
              <div>
                <dt>Added (UTC)</dt>
                <dd>
                  <time dateTime={organization.createdAt.toISOString()}>
                    {dateLabel(organization.createdAt)}
                  </time>
                </dd>
              </div>
              <div>
                <dt>Last activity</dt>
                <dd>
                  {history[0] ? (
                    <time dateTime={history[0].occurredAt.toISOString()}>
                      {dateLabel(history[0].occurredAt)}
                    </time>
                  ) : (
                    "No activity"
                  )}
                </dd>
              </div>
              <div>
                <dt>Visibility</dt>
                <dd>Authorized CRM members</dd>
              </div>
            </dl>
            {editable ? (
              <ArchiveForm kind="organization" id={organization.id} name={organization.name} />
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}
