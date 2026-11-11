import { FilterForm } from "@/app/components/filter-form";
import {
  Avatar,
  Badge,
  EmptyState,
  PageHeader,
  ScrollRegion,
  SectionTabs,
  Stat,
} from "@/app/components/ui";
import { requirePagePrincipal } from "@/lib/authz/guards";
import { canManageMembers } from "@/lib/authz/policy";
import { TeamReportFilterError, getTeamMembershipReport } from "@/lib/authz/team-admin";
import Link from "next/link";
import { notFound } from "next/navigation";
export const dynamic = "force-dynamic";
export default async function TeamReportPage({
  searchParams,
}: { searchParams: Promise<{ team?: string | string[]; role?: string | string[] }> }) {
  const principal = await requirePagePrincipal();
  if (!canManageMembers(principal)) notFound();
  let report: Awaited<ReturnType<typeof getTeamMembershipReport>>;
  try {
    report = await getTeamMembershipReport(principal.memberId, await searchParams);
  } catch (error) {
    if (!(error instanceof TeamReportFilterError)) throw error;
    return (
      <main className="workspace-shell">
        <div className="workspace-content">
          <PageHeader
            title="Membership report"
            description="Explore team assignments across the organization."
          />
          <div className="error-state" role="alert">
            <h2>These filters could not be applied</h2>
            <p>{error.message}</p>
            <Link className="button button-secondary" href="/admin/teams/report">
              Reset filters
            </Link>
          </div>
        </div>
      </main>
    );
  }
  const { teams, rows, counts, filters } = report;
  const filtered = Boolean(filters.team || filters.role);
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Membership report"
          description="Filter persisted team memberships by team and role."
          action={
            <Link className="button button-secondary" href="/admin/teams">
              Manage team access
            </Link>
          }
        />
        <SectionTabs
          label="Administration views"
          tabs={[
            { label: "Members", href: "/admin/teams", active: false },
            { label: "Membership report", href: "/admin/teams/report", active: true },
          ]}
        />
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
        <section className="data-panel" aria-label="Report results">
          <FilterForm
            key={`${filters.team ?? ""}:${filters.role ?? ""}`}
            action="/admin/teams/report"
          >
            <label>
              Team
              <select name="team" defaultValue={filters.team ?? ""}>
                <option value="">All teams</option>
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
                <option value="lead">Lead</option>
                <option value="member">Member</option>
              </select>
            </label>
            {filtered ? (
              <Link className="clear-filters" href="/admin/teams/report">
                Reset filters
              </Link>
            ) : null}
          </FilterForm>
          {rows.length === 0 ? (
            <EmptyState
              title="No memberships match these filters."
              description={
                filtered
                  ? "Try another team or role, or reset the filters to see every assignment."
                  : "Grant a member team access to see their assignment here."
              }
              action={
                <Link
                  className="button button-secondary"
                  href={filtered ? "/admin/teams/report" : "/admin/teams"}
                >
                  {filtered ? "Reset filters" : "Manage team access"}
                </Link>
              }
            />
          ) : (
            <ScrollRegion label="Matching memberships">
              <table className="data-table report-table">
                <caption className="sr-only">Matching team memberships</caption>
                <thead>
                  <tr>
                    <th scope="col">Member</th>
                    <th scope="col">Team</th>
                    <th scope="col">Role</th>
                    <th scope="col">Joined (UTC)</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => (
                    <tr key={`${row.teamId}:${row.memberId}`}>
                      <th scope="row">
                        <div className="person-cell">
                          <Avatar name={row.memberName} />
                          <strong>{row.memberName}</strong>
                        </div>
                      </th>
                      <td data-label="Team">{row.teamName}</td>
                      <td data-label="Role">
                        <Badge tone={row.role === "lead" ? "accent" : "neutral"}>{row.role}</Badge>
                      </td>
                      <td data-label="Joined (UTC)" className="date-cell">
                        <time dateTime={row.joinedAt.toISOString()}>
                          {row.joinedAt.toISOString().slice(0, 10)}
                        </time>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          )}
          <div className="table-footer">
            <span>
              {counts.assignments} {counts.assignments === 1 ? "assignment" : "assignments"} shown
            </span>
            <span>Active members only</span>
          </div>
        </section>
        <p className="report-note">
          A member can have several assignments. Counts reflect the filters above.
        </p>
      </div>
    </main>
  );
}
