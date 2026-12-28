import { DataTable, type TableRow } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { PeekPanel } from "@/app/components/peek-panel";
import { Avatar, Badge, EmptyState, PageHeader, SectionTabs, Stat } from "@/app/components/ui";
import { withParams } from "@/app/components/url-params";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { TeamReportFilterError, getTeamMembershipReport } from "@/lib/authz/team-admin";
import { ProgressionFilterError } from "@/lib/progression/errors";
import { type MemberRow, listMembers } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";

export const dynamic = "force-dynamic";

type View = "members" | "by-vertical" | "leads" | "everyone" | "report";
type Params = {
  view?: string;
  q?: string;
  team?: string;
  lifecycle?: string;
  role?: string;
  peek?: string | string[];
};
const VIEWS: { id: View; label: string }[] = [
  { id: "members", label: "Members" },
  { id: "by-vertical", label: "By vertical" },
  { id: "leads", label: "Leads" },
  { id: "everyone", label: "Everyone" },
  { id: "report", label: "Report" },
];

const href = (params: Record<string, string | undefined>) => {
  const search = withParams(
    "",
    Object.fromEntries(Object.entries(params).map(([key, value]) => [key, value ?? null])),
  );
  return `/people${search}`;
};

function Person({ row }: { row: { displayName: string } }) {
  return (
    <span className="person-cell">
      <Avatar name={row.displayName} />
      <strong>{row.displayName}</strong>
    </span>
  );
}
function Verticals({ row }: { row: MemberRow }) {
  return row.verticals.length ? (
    <>
      {row.verticals.map((entry) => (
        <Badge key={entry.teamId} tone={entry.role === "lead" ? "accent" : "neutral"}>
          {entry.role === "lead" ? `${entry.name} lead` : entry.name}
        </Badge>
      ))}
    </>
  ) : (
    <span className="muted">None</span>
  );
}
function Positions({ row }: { row: MemberRow }) {
  return row.appointments.length ? (
    <>
      {row.appointments.map((entry) => (
        <Badge key={entry.positionId}>{entry.title}</Badge>
      ))}
    </>
  ) : (
    <span className="muted">None</span>
  );
}
const memberRow = (row: MemberRow, scope?: string): TableRow => ({
  id: scope ? `${row.id}:${scope}` : row.id,
  href: `/people/${row.id}`,
  cells: [
    <Person key="n" row={row} />,
    <Verticals key="v" row={row} />,
    <Positions key="p" row={row} />,
  ],
  sort: [
    row.displayName,
    row.verticals.map((entry) => entry.name).join(", "),
    row.appointments.map((entry) => entry.title).join(", "),
  ],
});

export default async function PeoplePage({ searchParams }: { searchParams?: Promise<Params> }) {
  const principal = await requirePagePrincipal();
  const params = (await searchParams) ?? {};
  const peek = typeof params.peek === "string" ? params.peek : undefined;
  const admin = canManageMembers(principal);
  const requested = VIEWS.find((entry) => entry.id === params.view)?.id ?? "members";
  const view: View = requested === "report" && !admin ? "members" : requested;
  const keep = { q: params.q, team: params.team, lifecycle: params.lifecycle };
  const tabs = (
    <SectionTabs
      label="People views"
      tabs={VIEWS.filter((entry) => entry.id !== "report" || admin).map((entry) => ({
        label: entry.label,
        href: href({ view: entry.id === "members" ? undefined : entry.id, ...keep }),
        active: entry.id === view,
      }))}
    />
  );
  const header = (
    <PageHeader
      title="People"
      description="Everyone in BoilerBlockchain: their verticals, positions and history."
      action={
        <Link className="button button-secondary" href="/people/positions">
          Positions
        </Link>
      }
    />
  );

  if (view === "report") {
    let report: Awaited<ReturnType<typeof getTeamMembershipReport>>;
    try {
      report = await getTeamMembershipReport(principal.memberId, {
        team: params.team,
        role: params.role,
      });
    } catch (error) {
      if (!(error instanceof TeamReportFilterError)) throw error;
      return (
        <main className="workspace-shell">
          <div className="workspace-content">
            {header}
            {tabs}
            <div className="error-state" role="alert">
              <h2>These filters could not be applied</h2>
              <p>{error.message}</p>
              <Link className="button button-secondary" href={href({ view: "report" })}>
                Reset filters
              </Link>
            </div>
          </div>
        </main>
      );
    }
    const { teams, rows, counts, filters, roles } = report;
    const filtered = Boolean(filters.team || filters.role);
    const peeked = rows.filter((row) => row.memberId === peek?.split(":")[0]);
    return (
      <main className="workspace-shell">
        <div className="workspace-content">
          {header}
          {tabs}
          <FilterForm key="roles" action="/people" live>
            <input type="hidden" name="view" value="report" />
            <label>
              Vertical
              <select name="team" defaultValue={filters.team ?? ""}>
                <option value="">All verticals</option>
                {teams.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Role
              <select name="role" defaultValue={filters.role ?? ""}>
                <option value="">All roles</option>
                {roles.map((role) => (
                  <option key={role} value={role}>
                    {role === "lead" ? "Lead" : "Member"}
                  </option>
                ))}
              </select>
            </label>
          </FilterForm>
          <dl className="report-summary" aria-live="polite">
            <Stat
              label="Assignments"
              value={counts.assignments}
              hint="Matching the selected filters"
            />
            <Stat
              label="Distinct members"
              value={counts.members}
              hint="People with a matching assignment"
            />
            <Stat
              label="Lead assignments"
              value={counts.leads}
              hint="Matching assignments with lead access"
            />
          </dl>
          {rows.length ? (
            <DataTable
              caption="Vertical assignments matching the filters"
              label="Report results"
              columns={["Member", "Vertical", "Role", "Joined (UTC)"]}
              peek
              rows={rows.map((row) => ({
                id: `${row.memberId}:${row.teamId}`,
                href: `/people/${row.memberId}`,
                cells: [
                  <Person key="n" row={{ displayName: row.memberName }} />,
                  row.teamName,
                  <Badge key="r" tone={row.role === "lead" ? "accent" : "neutral"}>
                    {row.role === "lead" ? "Lead" : "Member"}
                  </Badge>,
                  <span key="j" className="mono">
                    {row.joinedAt.toISOString().slice(0, 10)}
                  </span>,
                ],
                sort: [row.memberName, row.teamName, row.role, row.joinedAt.toISOString()],
              }))}
            />
          ) : (
            <EmptyState
              title="No memberships match these filters."
              description={
                filtered
                  ? "Try another vertical or role, or reset the filters to see every assignment."
                  : "Grant a member vertical access to see their assignment here."
              }
              subject="member"
              action={
                <Link
                  className="button button-secondary"
                  href={filtered ? href({ view: "report" }) : "/admin/access"}
                >
                  {filtered ? "Reset filters" : "Manage vertical access"}
                </Link>
              }
            />
          )}
          <p className="table-count">
            {rows.length} {rows.length === 1 ? "assignment" : "assignments"} shown · active members
            only · a member can hold several assignments
          </p>
          {peeked[0] ? (
            <PeekPanel
              title={peeked[0].memberName}
              subtitle="Vertical assignments"
              fullHref={`/people/${peeked[0].memberId}`}
            >
              <dl>
                {peeked.map((row) => (
                  <div key={row.teamId} className="peek-pair">
                    <dt>{row.teamName}</dt>
                    <dd>{row.role === "lead" ? "Lead" : "Member"}</dd>
                  </div>
                ))}
              </dl>
            </PeekPanel>
          ) : null}
        </div>
      </main>
    );
  }

  let result: Awaited<ReturnType<typeof listMembers>> | null = null;
  try {
    result = await recordOr404(() =>
      listMembers(principal.memberId, {
        view: view === "everyone" ? "all" : "current",
        q: params.q ?? "",
        team: params.team ?? "",
        lifecycle: params.lifecycle ?? "",
      }),
    );
  } catch (error) {
    if (!(error instanceof ProgressionFilterError)) throw error;
  }
  if (!result) {
    return (
      <main className="workspace-shell">
        <div className="workspace-content">
          {header}
          {tabs}
          <EmptyState
            title="This filter is not available"
            description="One of the filters is not valid or you do not have access to it."
            subject="member"
            action={
              <Link
                className="button button-secondary"
                href={href({ view: view === "members" ? undefined : view })}
              >
                Clear filters
              </Link>
            }
          />
        </div>
      </main>
    );
  }
  const rows =
    view === "leads"
      ? result.rows.filter((row) =>
          row.verticals.some(
            (entry) => entry.role === "lead" && (!params.team || entry.teamId === params.team),
          ),
        )
      : result.rows;
  const peekedId = peek?.split(":")[0];
  const peeked = rows.find((row) => row.id === peekedId);
  const columns = ["Name", "Verticals", "Current positions"];
  const groups =
    view === "by-vertical"
      ? [
          ...result.teams
            .filter((entry) => !params.team || entry.id === params.team)
            .map((entry) => ({
              id: entry.id,
              name: entry.name,
              rows: rows.filter((row) => row.verticals.some((v) => v.teamId === entry.id)),
            })),
          ...(params.team
            ? []
            : [
                {
                  id: "none",
                  name: "No vertical",
                  rows: rows.filter((row) => !row.verticals.length),
                },
              ]),
        ].filter((group) => group.rows.length)
      : null;

  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        {header}
        {tabs}
        <FilterForm key={view} action="/people" live>
          {view !== "members" ? <input type="hidden" name="view" value={view} /> : null}
          <label>
            <span className="sr-only">Search by name</span>
            <input
              type="search"
              name="q"
              defaultValue={result.filters.q}
              placeholder="Search by name  /"
            />
          </label>
          <label>
            <span className="sr-only">Vertical</span>
            <select name="team" defaultValue={result.filters.team}>
              <option value="">All verticals</option>
              {result.teams.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
          {result.canFilterLifecycle ? (
            <label>
              <span className="sr-only">Lifecycle stage</span>
              <select name="lifecycle" defaultValue={result.filters.lifecycle}>
                <option value="">Any lifecycle stage</option>
                <option value="new">New</option>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
                <option value="alumni">Alumni</option>
              </select>
            </label>
          ) : null}
        </FilterForm>
        {rows.length === 0 ? (
          <EmptyState
            title="No matching people found"
            description="Try another name or clear the filters."
            subject="member"
          />
        ) : groups ? (
          groups.map((group) => (
            <section className="table-group" key={group.id} aria-label={group.name}>
              <h2 className="table-group-heading">
                {group.name} <span>{group.rows.length}</span>
              </h2>
              <DataTable
                caption={`${group.name} members`}
                label={group.name}
                columns={columns}
                peek
                rows={group.rows.map((row) => memberRow(row, group.id))}
              />
            </section>
          ))
        ) : (
          <DataTable
            caption={
              view === "everyone" ? "All people, including former members" : "Current members"
            }
            label="People"
            columns={columns}
            peek
            rows={rows.map((row) => memberRow(row))}
          />
        )}
        <p className="table-count">
          {rows.length} {rows.length === 1 ? "person" : "people"}
          {view === "everyone"
            ? " · includes former members whose accounts are no longer active"
            : ""}
        </p>
        {peeked ? (
          <PeekPanel title={peeked.displayName} fullHref={`/people/${peeked.id}`}>
            <dl>
              <dt>Verticals</dt>
              <dd>
                <Verticals row={peeked} />
              </dd>
              <dt>Current positions</dt>
              <dd>
                <Positions row={peeked} />
              </dd>
            </dl>
          </PeekPanel>
        ) : null}
      </div>
    </main>
  );
}
