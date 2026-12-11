import { db } from "@/db/client";
import { member, team, teamMembership } from "@/db/schema";
import { isBoardReader } from "@/lib/authz/board";
import { authorizeCrm, canManageMembers, resolvePrincipal } from "@/lib/authz/policy";
import { listProjects } from "@/lib/workspace/service";
import { asc, eq } from "drizzle-orm";

export type ShellIdentity = {
  name: string;
  permission: "administrator" | "leadership" | "member";
  admin: boolean;
  crm: boolean;
  board: boolean;
  teams: { id: string; name: string; role: "lead" | "member" }[];
  projects: { id: string; name: string; role: "lead" | "contributor" | "viewer" }[];
};

/**
 * What the shell may show, resolved on the server through the shared policies. The sidebar is a
 * convenience: every page still authorizes its own reads.
 */
export async function loadShellIdentity(memberId: string): Promise<ShellIdentity | null> {
  const principal = await resolvePrincipal(memberId);
  if (!principal) return null;
  const [[profile], teams, crm, board, projects] = await Promise.all([
    db
      .select({ name: member.displayName })
      .from(member)
      .where(eq(member.personId, principal.memberId)),
    db
      .select({ id: team.id, name: team.name, role: teamMembership.role })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(teamMembership.memberId, principal.memberId))
      .orderBy(asc(team.name)),
    authorizeCrm(principal.memberId, "read"),
    isBoardReader(principal.memberId),
    listProjects(principal.memberId),
  ]);
  return {
    name: profile?.name ?? "Member",
    permission: principal.orgPermission,
    admin: canManageMembers(principal),
    crm,
    board,
    teams,
    projects: projects.flatMap((entry) =>
      entry.role ? [{ id: entry.id, name: entry.name, role: entry.role }] : [],
    ),
  };
}
