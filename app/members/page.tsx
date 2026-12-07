import { FilterForm } from "@/app/components/filter-form";
import {
  Avatar,
  Badge,
  EmptyState,
  PageHeader,
  ScrollRegion,
  SectionTabs,
} from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { ProgressionFilterError } from "@/lib/progression/errors";
import { listMembers } from "@/lib/progression/read";
import { recordOr404 } from "@/lib/workspace/page";
import Link from "next/link";

type Params = { view?: string; q?: string; team?: string; lifecycle?: string };

export default async function MembersPage({ searchParams }: { searchParams?: Promise<Params> }) {
  const p = await requirePagePrincipal();
  const params = (await searchParams) ?? {};
  const view = params.view === "all" ? "all" : "current";
  const query = {
    view,
    q: params.q ?? "",
    team: params.team ?? "",
    lifecycle: params.lifecycle ?? "",
  };
  let result: Awaited<ReturnType<typeof listMembers>> | null = null;
  try {
    result = await recordOr404(() => listMembers(p.memberId, query));
  } catch (error) {
    if (!(error instanceof ProgressionFilterError)) throw error;
  }
  const tab = (target: string) => {
    const next = new URLSearchParams();
    if (target === "all") next.set("view", "all");
    return `/members${next.size ? `?${next}` : ""}`;
  };
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Members"
          description="Who is in BoilerBlockchain now, and who has been part of it."
          action={
            <Link className="button button-secondary" href="/members/positions">
              Positions
            </Link>
          }
        />
        <SectionTabs
          label="Member views"
          tabs={[
            { label: "Current members", href: tab("current"), active: view === "current" },
            { label: "All people", href: tab("all"), active: view === "all" },
          ]}
        />
        {!result ? (
          <EmptyState
            title="This filter is not available"
            description="One of the filters is not valid or you do not have access to it."
            subject="member"
            action={
              <Link className="button button-secondary" href={tab(view)}>
                Clear filters
              </Link>
            }
          />
        ) : (
          <>
            <FilterForm action="/members">
              {view === "all" ? <input type="hidden" name="view" value="all" /> : null}
              <label>
                <span className="sr-only">Search by name</span>
                <input
                  type="search"
                  name="q"
                  defaultValue={result.filters.q}
                  placeholder="Search by name"
                />
              </label>
              <label>
                <span className="sr-only">Vertical</span>
                <select name="team" defaultValue={result.filters.team}>
                  <option value="">All verticals</option>
                  {result.teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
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
            {result.rows.length ? (
              <section className="data-panel" aria-label="Members">
                <ScrollRegion label="Member list">
                  <table className="data-table directory-table member-directory">
                    <caption className="sr-only">
                      {view === "all" ? "All people, including former members" : "Current members"}
                    </caption>
                    <thead>
                      <tr>
                        <th scope="col">Name</th>
                        <th scope="col">Current positions</th>
                        <th scope="col">Verticals</th>
                      </tr>
                    </thead>
                    <tbody>
                      {result.rows.map((row) => (
                        <tr key={row.id}>
                          <th scope="row">
                            <Link className="person-cell" href={`/members/${row.id}`}>
                              <Avatar name={row.displayName} />
                              <strong>{row.displayName}</strong>
                            </Link>
                          </th>
                          <td data-label="Current positions">
                            {row.appointments.length ? (
                              row.appointments.map((entry) => (
                                <Badge key={entry.positionId}>{entry.title}</Badge>
                              ))
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </td>
                          <td data-label="Verticals">
                            {row.verticals.length ? (
                              row.verticals.map((entry) => (
                                <Badge
                                  key={entry.teamId}
                                  tone={entry.role === "lead" ? "accent" : "neutral"}
                                >
                                  {entry.role === "lead" ? `${entry.name} lead` : entry.name}
                                </Badge>
                              ))
                            ) : (
                              <span className="muted">None</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </ScrollRegion>
              </section>
            ) : (
              <EmptyState
                title="No matching members found"
                description="Try another name or clear the filters."
                subject="member"
              />
            )}
            {view === "all" ? (
              <p className="report-note">
                All people includes former members whose accounts are no longer active.
              </p>
            ) : null}
          </>
        )}
      </div>
    </main>
  );
}
