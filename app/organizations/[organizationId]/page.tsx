import { ActivityTimeline } from "@/app/components/activity-timeline";
import { StageBlocks } from "@/app/components/blocks";
import { Email, Owner, Website } from "@/app/components/crm-cells";
import {
  ArchiveForm,
  ContactForm,
  MainContactForm,
  NewDealForm,
  OrganizationForm,
} from "@/app/components/crm-forms";
import { MoreActions } from "@/app/components/more-actions";
import { NextStep } from "@/app/components/next-step";
import { CrmRelatedProjects } from "@/app/components/project-relationships";
import { Avatar, Badge, DueDate } from "@/app/components/ui";
import { RecordSection, WorkspaceRecord } from "@/app/components/workspace-record";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { INACTIVE_STAGES } from "@/lib/crm/presentation";
import {
  CrmNotFoundError,
  getOrganizationDetail,
  listCrmActivity,
  listCrmOwners,
} from "@/lib/crm/service";
import { date, label } from "@/lib/workspace/presentation";
import { getCrmRelatedProjects } from "@/lib/workspace/project-crm";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

const TABS = ["overview", "contacts", "deals", "projects", "activity"] as const;
const SUBJECTS: Record<string, string> = { external_contact: "contact", opportunity: "deal" };

export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ organizationId: string }>;
  searchParams?: Promise<{ tab?: string | string[] }>;
}) {
  const { memberId: actor } = await requirePagePrincipal();
  const { organizationId } = await params;
  if (!z.string().uuid().safeParse(organizationId).success) notFound();
  if (!(await authorizeCrm(actor, "read"))) notFound();
  const detail = await getOrganizationDetail(actor, organizationId).catch((error) => {
    if (error instanceof CrmNotFoundError) notFound();
    throw error;
  });
  const [canWrite, history, owners, projects] = await Promise.all([
    authorizeCrm(actor, "write"),
    listCrmActivity(actor, organizationId),
    listCrmOwners(actor),
    getCrmRelatedProjects(actor, "organization", organizationId),
  ]);
  const { organization, contacts, opportunities: deals } = detail;
  const archived = Boolean(organization.archivedAt);
  const editable = canWrite && !archived;
  const requested = (await searchParams)?.tab;
  const tab = TABS.find((entry) => entry === requested) ?? "overview";
  const path = `/organizations/${organization.id}`;
  const href = (target: (typeof TABS)[number]) =>
    target === "overview" ? path : `${path}?tab=${target}`;

  const ownerName = (id: string | null) =>
    id ? (owners.find((entry) => entry.id === id)?.displayName ?? "Former owner") : null;
  const activeContacts = contacts.filter((entry) => !entry.archivedAt);
  const archivedContacts = contacts.filter((entry) => entry.archivedAt);
  const activeDeals = deals.filter((entry) => !entry.archivedAt);
  const archivedDeals = deals.filter((entry) => entry.archivedAt);
  const followUps = activeDeals
    .filter((entry) => entry.nextFollowUp && !INACTIVE_STAGES.includes(entry.stage))
    .sort((a, b) => (a.nextFollowUp ?? "").localeCompare(b.nextFollowUp ?? ""));
  const soonest = followUps[0];
  const mainContact = activeContacts.find((entry) => entry.personId === organization.mainContactId);
  const names = new Map([
    ...contacts.map((entry) => [entry.personId, entry.displayName] as const),
    ...deals.map((entry) => [entry.id, entry.title] as const),
  ]);
  const timeline = history.map((entry) => ({
    id: entry.id,
    actor: { name: entry.actorName },
    verb: entry.verb,
    target: {
      kind: SUBJECTS[entry.subjectType] ?? entry.subjectType,
      name: names.get(entry.subjectId),
    },
    fields: entry.payload.fields,
    occurredAt: entry.occurredAt,
  }));

  const dealItem = (entry: (typeof deals)[number]) => (
    <li key={entry.id}>
      <Link className="deal-row" href={`/deals/${entry.id}`}>
        <span>
          <strong>{entry.title}</strong>
          <small>
            {ownerName(entry.ownerId) ?? "Unassigned"} · {label(entry.kind)}
          </small>
        </span>
        <StageBlocks stage={entry.stage} />
        <DueDate
          value={entry.nextFollowUp}
          complete={Boolean(entry.archivedAt) || INACTIVE_STAGES.includes(entry.stage)}
        />
      </Link>
    </li>
  );

  return (
    <WorkspaceRecord
      title={organization.name}
      backHref="/organizations"
      backLabel="Organizations"
      badges={archived ? <Badge tone="warning">Archived</Badge> : undefined}
      action={editable ? <OrganizationForm record={organization} /> : undefined}
      tabs={[
        { label: "Overview", href: href("overview"), active: tab === "overview" },
        {
          label: "Contacts",
          href: href("contacts"),
          active: tab === "contacts",
          count: activeContacts.length,
        },
        { label: "Deals", href: href("deals"), active: tab === "deals", count: activeDeals.length },
        {
          label: "Projects",
          href: href("projects"),
          active: tab === "projects",
          count: projects.organizations.length + projects.opportunities.length,
        },
        {
          label: "Activity",
          href: href("activity"),
          active: tab === "activity",
          count: history.length,
        },
      ]}
      properties={[
        { label: "Owner", value: <Owner name={ownerName(organization.relationshipOwnerId)} /> },
        { label: "Website", value: <Website value={organization.website} /> },
        { label: "Added (UTC)", value: date(organization.createdAt) },
        {
          label: "Last activity",
          value: history[0] ? date(history[0].occurredAt) : "No activity",
        },
      ]}
      management={
        editable ? (
          <ArchiveForm kind="organization" id={organization.id} name={organization.name} />
        ) : undefined
      }
    >
      {tab === "overview" ? (
        <>
          {soonest ? (
            <NextStep deal={soonest} closed={archived} editable={editable} showDeal />
          ) : null}
          {mainContact ? (
            <section className="main-contact" aria-label="Main contact">
              <Avatar name={mainContact.displayName} />
              <div>
                <small>Main contact</small>
                <strong>{mainContact.displayName}</strong>
                {mainContact.title ? <span>{mainContact.title}</span> : null}
              </div>
              {mainContact.email ? <Email value={mainContact.email} /> : null}
            </section>
          ) : null}
          <RecordSection title="About">
            <p className="relationship-description long-text">
              {organization.description || "No description yet."}
            </p>
          </RecordSection>
          <RecordSection title="Follow-ups" action={<Link href={href("deals")}>View deals</Link>}>
            {followUps.length ? (
              <ul className="relationship-records">{followUps.map(dealItem)}</ul>
            ) : (
              <p className="relationship-empty">
                No follow-ups scheduled. Dates set on deals appear here.
              </p>
            )}
          </RecordSection>
          <RecordSection
            title="Recent activity"
            action={<Link href={href("activity")}>View all</Link>}
          >
            <ActivityTimeline entries={timeline.slice(0, 3)} />
          </RecordSection>
        </>
      ) : null}
      {tab === "contacts" ? (
        <RecordSection
          title="Contacts"
          action={editable ? <ContactForm organizationId={organization.id} /> : undefined}
        >
          {activeContacts.length ? (
            <ul className="relationship-records">
              {activeContacts.map((contact) => (
                <li className="relationship-contact" key={contact.personId}>
                  <Avatar name={contact.displayName} />
                  <div className="relationship-contact-copy">
                    <strong>
                      {contact.displayName}{" "}
                      {contact.personId === organization.mainContactId ? (
                        <Badge tone="accent">Main contact</Badge>
                      ) : null}
                    </strong>
                    {contact.title ? <small>{contact.title}</small> : null}
                    {contact.email ? <Email value={contact.email} /> : null}
                    {contact.notes ? <p className="long-text">{contact.notes}</p> : null}
                  </div>
                  {editable ? (
                    <div className="row-actions">
                      <ContactForm record={contact} />
                      <MoreActions label={`More actions for ${contact.displayName}`}>
                        <MainContactForm
                          organizationId={organization.id}
                          contact={contact}
                          isMain={contact.personId === organization.mainContactId}
                        />
                        <ArchiveForm
                          kind="contact"
                          id={contact.personId}
                          name={contact.displayName}
                        />
                      </MoreActions>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p className="relationship-empty">No contacts yet.</p>
          )}
          {archivedContacts.length ? (
            <details className="relationship-archived">
              <summary>Archived contacts ({archivedContacts.length})</summary>
              <ul className="relationship-records">
                {archivedContacts.map((contact) => (
                  <li className="relationship-contact" key={contact.personId}>
                    <span>{contact.displayName}</span>
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </RecordSection>
      ) : null}
      {tab === "deals" ? (
        <RecordSection
          title="Deals"
          action={editable ? <NewDealForm organizationId={organization.id} /> : undefined}
        >
          {activeDeals.length ? (
            <ul className="relationship-records">{activeDeals.map(dealItem)}</ul>
          ) : (
            <p className="relationship-empty">No deals yet.</p>
          )}
          {archivedDeals.length ? (
            <details className="relationship-archived">
              <summary>Archived deals ({archivedDeals.length})</summary>
              <ul className="relationship-records">{archivedDeals.map(dealItem)}</ul>
            </details>
          ) : null}
        </RecordSection>
      ) : null}
      {tab === "projects" ? <CrmRelatedProjects data={projects} /> : null}
      {tab === "activity" ? (
        <RecordSection
          title="Activity"
          action={<span className="muted">Latest {history.length} entries</span>}
        >
          <ActivityTimeline entries={timeline} />
        </RecordSection>
      ) : null}
    </WorkspaceRecord>
  );
}
