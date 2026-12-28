import { StageBlocks } from "@/app/components/blocks";
import { Owner } from "@/app/components/crm-cells";
import {
  AdvanceStageForm,
  EditDealForm,
  FollowUpForm,
  NewDealForm,
  StageForm,
} from "@/app/components/crm-forms";
import { DataTable } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { PeekPanel } from "@/app/components/peek-panel";
import {
  Avatar,
  Badge,
  DueDate,
  EmptyState,
  PageHeader,
  ScrollRegion,
  SectionTabs,
} from "@/app/components/ui";
import { single, withParams } from "@/app/components/url-params";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { authorizeCrm } from "@/lib/authz/policy";
import { DEAL_STAGES, INACTIVE_STAGES } from "@/lib/crm/presentation";
import {
  getOpportunityDetail,
  listCrmOwners,
  listOrganizations,
  listPipeline,
} from "@/lib/crm/service";
import { label } from "@/lib/workspace/presentation";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";

type View = "open" | "overdue" | "next7" | "inactive";
const VIEWS: { id: View; label: string }[] = [
  { id: "open", label: "Open" },
  { id: "overdue", label: "Overdue" },
  { id: "next7", label: "Next 7 days" },
  { id: "inactive", label: "Dormant and closed" },
];
type Params = Partial<
  Record<"view" | "layout" | "q" | "stage" | "owner" | "peek", string | string[]>
>;

const isInactive = (stage: string) => INACTIVE_STAGES.includes(stage);
const href = (params: { view: View; board?: boolean; q?: string; owner?: string }) =>
  `/deals${withParams("", {
    view: params.view === "open" ? null : params.view,
    layout: params.board ? "board" : null,
    q: params.q ?? null,
    owner: params.owner ?? null,
  })}`;

export default async function DealsPage({ searchParams }: { searchParams?: Promise<Params> }) {
  const principal = await requirePagePrincipal();
  const actor = principal.memberId;
  if (!(await authorizeCrm(actor, "read"))) notFound();
  const params = (await searchParams) ?? {};
  const view = VIEWS.find((entry) => entry.id === params.view)?.id ?? "open";
  const board = params.layout === "board";
  const q = single(params.q) ?? "";
  const ownerId = z.string().uuid().safeParse(params.owner).data;
  // Only stages that can appear in this view are offered; any other value is ignored.
  const stages = DEAL_STAGES.filter((entry) => isInactive(entry) === (view === "inactive"));
  const stage = stages.find((entry) => entry === params.stage);
  const peek = single(params.peek);

  const [canWrite, owners, all, overdue, next7] = await Promise.all([
    authorizeCrm(actor, "write"),
    listCrmOwners(actor),
    listPipeline(actor, { ownerId }),
    listPipeline(actor, { ownerId, due: "overdue" }),
    listPipeline(actor, { ownerId, due: "next7" }),
  ]);
  const found = (rows: typeof all) =>
    rows.filter((row) =>
      `${row.title} ${row.organizationName} ${row.ownerName ?? ""}`
        .toLowerCase()
        .includes(q.trim().toLowerCase()),
    );
  const byView: Record<View, typeof all> = {
    open: found(all.filter((row) => !isInactive(row.stage))),
    overdue: found(overdue),
    next7: found(next7),
    inactive: found(all.filter((row) => isInactive(row.stage))),
  };
  const rows = byView[view].filter((row) => !stage || row.stage === stage);
  const peeked = rows.some((row) => row.id === peek)
    ? await getOpportunityDetail(actor, peek ?? "")
    : null;
  const organizations = canWrite ? await listOrganizations(actor) : [];
  const filtered = Boolean(q || stage || ownerId);

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Deals"
          description="Sponsorships, collaborations and grants, with the next follow-up."
          action={organizations.length ? <NewDealForm organizations={organizations} /> : undefined}
        />
        <SectionTabs
          label="Deal views"
          tabs={VIEWS.map((entry) => ({
            label: entry.label,
            href: href({ view: entry.id, board, q, owner: ownerId }),
            active: entry.id === view,
            count: byView[entry.id].length,
          }))}
        />
        <FilterForm key={`${view}-${board}`} action="/deals" live>
          {view === "open" ? null : <input type="hidden" name="view" value={view} />}
          {board ? <input type="hidden" name="layout" value="board" /> : null}
          <label>
            <span className="sr-only">Search deals</span>
            <input type="search" name="q" defaultValue={q} placeholder="Search deals  /" />
          </label>
          <label>
            <span className="sr-only">Stage</span>
            <select name="stage" defaultValue={stage ?? ""}>
              <option value="">All stages</option>
              {stages.map((value) => (
                <option key={value} value={value}>
                  {label(value)}
                </option>
              ))}
            </select>
          </label>
          <label>
            <span className="sr-only">Owner</span>
            <select name="owner" defaultValue={ownerId ?? ""}>
              <option value="">All owners</option>
              {owners.map((owner) => (
                <option key={owner.id} value={owner.id}>
                  {owner.displayName}
                </option>
              ))}
            </select>
          </label>
          <nav className="segmented" aria-label="Layout">
            <Link
              href={href({ view, q, owner: ownerId })}
              aria-current={board ? undefined : "page"}
            >
              Table
            </Link>
            <Link
              href={href({ view, board: true, q, owner: ownerId })}
              aria-current={board ? "page" : undefined}
            >
              Board
            </Link>
          </nav>
        </FilterForm>
        {rows.length && board ? (
          <ScrollRegion label="Deals by stage">
            <div className="deal-board">
              {stages
                .filter((entry) => !stage || entry === stage)
                .map((entry) => {
                  const column = rows.filter((row) => row.stage === entry);
                  return (
                    <section key={entry} aria-label={`${label(entry)}: ${column.length}`}>
                      <h2 data-stage={entry}>
                        {label(entry)} <span>{column.length}</span>
                      </h2>
                      <ul>
                        {column.map((row) => (
                          <li key={row.id}>
                            <Link href={`/deals/${row.id}`}>{row.title}</Link>
                            <small>{row.organizationName}</small>
                            {row.nextStep ? <p>{row.nextStep}</p> : null}
                            <div className="deal-card-foot">
                              <DueDate value={row.nextFollowUp} complete={isInactive(row.stage)} />
                              <Owner name={row.ownerName} />
                            </div>
                            {canWrite ? <AdvanceStageForm record={row} /> : null}
                          </li>
                        ))}
                      </ul>
                      {column.length ? null : <p className="muted">Nothing here</p>}
                    </section>
                  );
                })}
            </div>
          </ScrollRegion>
        ) : rows.length ? (
          <DataTable
            caption="Deals matching the filters"
            label="Deals"
            columns={["Deal", "Organization", "Owner", "Stage", "Follow-up"]}
            peek
            defaultSort="4"
            rows={rows.map((row) => ({
              id: row.id,
              href: `/deals/${row.id}`,
              cells: [
                <span className="deal-name" key="t">
                  <Avatar name={row.organizationName} />
                  <span>
                    {row.title}
                    {row.nextStep ? <small>{row.nextStep}</small> : null}
                  </span>
                </span>,
                <Link key="o" className="subtle-link" href={`/organizations/${row.organizationId}`}>
                  {row.organizationName}
                </Link>,
                <Owner key="p" name={row.ownerName} />,
                <StageBlocks key="s" stage={row.stage} />,
                <DueDate key="f" value={row.nextFollowUp} complete={isInactive(row.stage)} />,
              ],
              // Stages sort in working order, not alphabetically.
              sort: [
                row.title,
                row.organizationName,
                row.ownerName ?? "",
                String(DEAL_STAGES.indexOf(row.stage)),
                row.nextFollowUp ?? "",
              ],
            }))}
          />
        ) : (
          <EmptyState
            title={filtered ? "No matching deals found" : "No deals here"}
            description={
              filtered
                ? "Try another search, stage or owner."
                : view === "open"
                  ? "Add a deal to track a sponsorship, collaboration or grant."
                  : "Deals appear here when they match this view."
            }
            action={
              filtered ? (
                <Link className="button button-secondary" href={href({ view, board })}>
                  Clear filters
                </Link>
              ) : undefined
            }
          />
        )}
        <p className="table-count">
          {rows.length} {rows.length === 1 ? "deal" : "deals"}
        </p>
        {peeked ? (
          <PeekPanel
            title={peeked.opportunity.title}
            subtitle={peeked.organization.name}
            fullHref={`/deals/${peeked.opportunity.id}`}
            actions={
              canWrite ? (
                <>
                  {isInactive(peeked.opportunity.stage) ? null : (
                    <FollowUpForm record={peeked.opportunity} />
                  )}
                  <EditDealForm record={peeked.opportunity} owners={owners} />
                </>
              ) : undefined
            }
          >
            <StageBlocks stage={peeked.opportunity.stage} />
            <dl>
              {peeked.opportunity.nextStep ? (
                <>
                  <dt>Next step</dt>
                  <dd>{peeked.opportunity.nextStep}</dd>
                </>
              ) : null}
              <dt>Stage</dt>
              <dd>
                {canWrite ? (
                  <StageForm record={peeked.opportunity} />
                ) : (
                  <Badge>{label(peeked.opportunity.stage)}</Badge>
                )}
              </dd>
              <dt>Next follow-up</dt>
              <dd>
                <DueDate
                  value={peeked.opportunity.nextFollowUp}
                  complete={isInactive(peeked.opportunity.stage)}
                />
              </dd>
              <dt>Owner</dt>
              <dd>
                <Owner name={peeked.ownerName} />
              </dd>
              <dt>Type</dt>
              <dd>{label(peeked.opportunity.kind)}</dd>
              <dt>Description</dt>
              <dd className="long-text">
                {peeked.opportunity.description || "No description yet"}
              </dd>
              <dt>Notes</dt>
              <dd className="long-text">{peeked.opportunity.notes || "No notes yet"}</dd>
            </dl>
          </PeekPanel>
        ) : null}
      </div>
    </main>
  );
}
