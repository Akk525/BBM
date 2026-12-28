import { Email, Owner, Website } from "@/app/components/crm-cells";
import { ContactForm, NewDealForm, OrganizationForm } from "@/app/components/crm-forms";
import { DataTable } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { PeekPanel } from "@/app/components/peek-panel";
import { DueDate, EmptyState, PageHeader, SectionTabs } from "@/app/components/ui";
import { single, withParams } from "@/app/components/url-params";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { INACTIVE_STAGES } from "@/lib/crm/presentation";
import { listContacts, listCrmOwners, listOrganizations, listPipeline } from "@/lib/crm/service";
import { date } from "@/lib/workspace/presentation";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

type View = "active" | "contacts" | "archived";
const VIEWS: { id: View; label: string }[] = [
  { id: "active", label: "Active" },
  { id: "contacts", label: "Contacts" },
  { id: "archived", label: "Archived" },
];
type Params = Partial<Record<"view" | "q" | "owner" | "peek", string | string[]>>;

const href = (params: { view: View; q?: string; owner?: string }) =>
  `/organizations${withParams("", {
    view: params.view === "active" ? null : params.view,
    q: params.q ?? null,
    owner: params.owner ?? null,
  })}`;
const matches = (query: string, ...values: (string | null)[]) =>
  values.join(" ").toLowerCase().includes(query.trim().toLowerCase());

export default async function OrganizationsPage({
  searchParams,
}: { searchParams?: Promise<Params> }) {
  const principal = await requirePagePrincipal();
  const actor = principal.memberId;
  if (!(await authorizeCrm(actor, "read"))) notFound();
  const params = (await searchParams) ?? {};
  const view = VIEWS.find((entry) => entry.id === params.view)?.id ?? "active";
  const q = single(params.q) ?? "";
  const owner = single(params.owner) ?? "";
  const peek = single(params.peek);
  const canWrite = await authorizeCrm(actor, "write");

  const page = (filters: ReactNode, content: ReactNode) => (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Organizations"
          description="Partners, their contacts and the deals in progress."
          action={canWrite && view === "active" ? <OrganizationForm /> : undefined}
        />
        <SectionTabs
          label="Organization views"
          tabs={VIEWS.map((entry) => ({
            label: entry.label,
            href: href({ view: entry.id, q }),
            active: entry.id === view,
          }))}
        />
        <FilterForm key={view} action="/organizations" live>
          {view === "active" ? null : <input type="hidden" name="view" value={view} />}
          <label>
            <span className="sr-only">
              {view === "contacts" ? "Search contacts" : "Search organizations"}
            </span>
            <input
              type="search"
              name="q"
              defaultValue={q}
              placeholder={view === "contacts" ? "Search contacts  /" : "Search organizations  /"}
            />
          </label>
          {filters}
        </FilterForm>
        {content}
      </div>
    </main>
  );
  const clear = (
    <Link className="button button-secondary" href={href({ view })}>
      Clear filters
    </Link>
  );

  if (view === "contacts") {
    const all = await listContacts(actor);
    const rows = all.filter((row) =>
      matches(q, row.displayName, row.title, row.email, row.organizationName),
    );
    const peeked = rows.find((row) => row.personId === peek);
    return page(
      null,
      <>
        {rows.length ? (
          <DataTable
            caption="Contacts at active organizations"
            label="Contacts"
            columns={["Name", "Title", "Organization", "Email"]}
            peek
            defaultSort="0"
            rows={rows.map((row) => ({
              id: row.personId,
              href: `/organizations/${row.organizationId}?tab=contacts`,
              cells: [
                row.displayName,
                row.title ?? <span className="muted">Not provided</span>,
                <Link key="o" className="subtle-link" href={`/organizations/${row.organizationId}`}>
                  {row.organizationName}
                </Link>,
                <Email key="e" value={row.email} />,
              ],
              sort: [row.displayName, row.title ?? "", row.organizationName, row.email ?? ""],
            }))}
          />
        ) : (
          <EmptyState
            title={all.length ? "No matching contacts found" : "No contacts yet"}
            description={
              all.length
                ? "Try another name, email or organization."
                : "Contacts are added from an organization's page."
            }
            subject="member"
            action={all.length ? clear : undefined}
          />
        )}
        <p className="table-count">
          {rows.length} {rows.length === 1 ? "contact" : "contacts"}
        </p>
        {peeked ? (
          <PeekPanel
            title={peeked.displayName}
            subtitle={peeked.title ?? undefined}
            fullHref={`/organizations/${peeked.organizationId}?tab=contacts`}
            fullLabel="Open organization"
            actions={canWrite ? <ContactForm record={peeked} /> : undefined}
          >
            <dl>
              <dt>Organization</dt>
              <dd>{peeked.organizationName}</dd>
              <dt>Email</dt>
              <dd>
                <Email value={peeked.email} />
              </dd>
              <dt>Notes</dt>
              <dd className="long-text">{peeked.notes || "No notes yet"}</dd>
            </dl>
          </PeekPanel>
        ) : null}
      </>,
    );
  }

  const archived = view === "archived";
  const [all, owners, deals] = await Promise.all([
    listOrganizations(actor, archived),
    listCrmOwners(actor),
    listPipeline(actor),
  ]);
  const ownerName = (id: string | null) =>
    id ? (owners.find((entry) => entry.id === id)?.displayName ?? "Former owner") : null;
  const work = new Map<string, { open: number; next: string | null }>();
  for (const deal of deals) {
    if (INACTIVE_STAGES.includes(deal.stage)) continue;
    // Deals arrive ordered by follow-up, so the first date seen is the next one.
    const entry = work.get(deal.organizationId) ?? { open: 0, next: deal.nextFollowUp };
    work.set(deal.organizationId, { ...entry, open: entry.open + 1 });
  }
  const rows = all.filter(
    (row) =>
      matches(q, row.name, row.description, row.website) &&
      (!owner ||
        (owner === "unassigned" ? !row.relationshipOwnerId : row.relationshipOwnerId === owner)),
  );
  const peeked = rows.find((row) => row.id === peek);
  return page(
    <label>
      <span className="sr-only">Owner</span>
      <select name="owner" defaultValue={owner}>
        <option value="">All owners</option>
        <option value="unassigned">Unassigned</option>
        {owners.map((entry) => (
          <option key={entry.id} value={entry.id}>
            {entry.displayName}
          </option>
        ))}
      </select>
    </label>,
    <>
      {rows.length ? (
        <DataTable
          caption={archived ? "Archived organizations" : "Active organizations"}
          label="Organizations"
          columns={
            archived
              ? ["Organization", "Website", "Owner", "Archived (UTC)"]
              : ["Organization", "Website", "Owner", "Open deals", "Next follow-up"]
          }
          peek
          defaultSort="0"
          rows={rows.map((row) => {
            const name = ownerName(row.relationshipOwnerId);
            const { open, next } = work.get(row.id) ?? { open: 0, next: null };
            const shared = {
              id: row.id,
              href: `/organizations/${row.id}`,
              cells: [
                row.name,
                <Website key="w" value={row.website} />,
                <Owner key="o" name={name} />,
              ],
              sort: [row.name, row.website ?? "", name ?? ""],
            };
            return archived
              ? {
                  ...shared,
                  cells: [...shared.cells, date(row.archivedAt)],
                  sort: [...shared.sort, row.archivedAt?.toISOString() ?? ""],
                }
              : {
                  ...shared,
                  cells: [...shared.cells, String(open), <DueDate key="f" value={next} />],
                  sort: [...shared.sort, String(open), next ?? ""],
                };
          })}
        />
      ) : (
        <EmptyState
          title={
            all.length
              ? "No matching organizations found"
              : archived
                ? "No archived organizations"
                : "No organizations yet"
          }
          description={
            all.length
              ? "Try another search or owner."
              : archived
                ? "Archived organizations stay readable here, with their history."
                : "Add an organization to track its contacts and deals."
          }
          action={all.length ? clear : undefined}
        />
      )}
      <p className="table-count">
        {rows.length} {rows.length === 1 ? "organization" : "organizations"}
      </p>
      {peeked ? (
        <PeekPanel
          title={peeked.name}
          subtitle={archived ? "Archived organization" : undefined}
          fullHref={`/organizations/${peeked.id}`}
          actions={
            canWrite && !archived ? (
              <>
                <NewDealForm organizationId={peeked.id} />
                <ContactForm organizationId={peeked.id} />
                <OrganizationForm record={peeked} />
              </>
            ) : undefined
          }
        >
          <dl>
            <dt>Owner</dt>
            <dd>
              <Owner name={ownerName(peeked.relationshipOwnerId)} />
            </dd>
            <dt>Website</dt>
            <dd>
              <Website value={peeked.website} />
            </dd>
            {archived ? null : (
              <>
                <dt>Open deals</dt>
                <dd>{work.get(peeked.id)?.open ?? 0}</dd>
                <dt>Next follow-up</dt>
                <dd>
                  <DueDate value={work.get(peeked.id)?.next ?? null} />
                </dd>
              </>
            )}
            <dt>Added (UTC)</dt>
            <dd>{date(peeked.createdAt)}</dd>
            <dt>Description</dt>
            <dd className="long-text">{peeked.description || "No description yet"}</dd>
          </dl>
        </PeekPanel>
      ) : null}
    </>,
  );
}
