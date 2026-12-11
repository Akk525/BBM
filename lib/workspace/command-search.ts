import { authorizeCrm } from "@/lib/authz/policy";
import { listOrganizations, listPipeline } from "@/lib/crm/service";
import { listMembers } from "@/lib/progression/read";
import { listMeetings, listProjects } from "@/lib/workspace/service";

export type SearchResult = {
  kind: "person" | "project" | "meeting" | "organization" | "deal";
  id: string;
  label: string;
  href: string;
  detail?: string;
};

const PER_KIND = 5;

/**
 * Name search over the existing scoped services: each list is already filtered to what the actor
 * may read (board meetings to board readers, CRM to CRM readers) before any matching happens.
 */
export async function searchWorkspace(actorId: string, rawQuery: string): Promise<SearchResult[]> {
  const query = rawQuery.trim().slice(0, 80);
  if (query.length < 2) return [];
  const needle = query.toLowerCase();
  const matches = (value: string) => value.toLowerCase().includes(needle);
  const [people, projects, meetings, crm] = await Promise.all([
    listMembers(actorId, { view: "current", q: query }),
    listProjects(actorId),
    listMeetings(actorId),
    authorizeCrm(actorId, "read"),
  ]);
  const [organizations, deals] = crm
    ? await Promise.all([listOrganizations(actorId), listPipeline(actorId)])
    : [[], []];
  return [
    ...people.rows.slice(0, PER_KIND).map(
      (row): SearchResult => ({
        kind: "person",
        id: row.id,
        label: row.displayName,
        href: `/people/${row.id}`,
      }),
    ),
    ...projects
      .filter((row) => matches(row.name))
      .slice(0, PER_KIND)
      .map(
        (row): SearchResult => ({
          kind: "project",
          id: row.id,
          label: row.name,
          href: `/projects/${row.id}`,
          detail: row.teamName ?? undefined,
        }),
      ),
    ...meetings
      .filter((row) => matches(row.record.title))
      .slice(0, PER_KIND)
      .map(
        (row): SearchResult => ({
          kind: "meeting",
          id: row.record.id,
          label: row.record.title,
          href: `/meetings/${row.record.id}`,
          detail: row.record.kind === "board" ? "Board meeting" : (row.teamName ?? undefined),
        }),
      ),
    ...organizations
      .filter((row) => matches(row.name))
      .slice(0, PER_KIND)
      .map(
        (row): SearchResult => ({
          kind: "organization",
          id: row.id,
          label: row.name,
          href: `/crm/${row.id}`,
        }),
      ),
    ...deals
      .filter((row) => matches(row.title))
      .slice(0, PER_KIND)
      .map(
        (row): SearchResult => ({
          kind: "deal",
          id: row.id,
          label: row.title,
          href: `/crm/opportunities/${row.id}`,
          detail: row.organizationName,
        }),
      ),
  ];
}
