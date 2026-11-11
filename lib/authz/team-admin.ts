import { db } from "@/db/client";
import { member, team, teamMembership } from "@/db/schema";
import { and, asc, count, countDistinct, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { type TeamRole, canManageMembers, resolvePrincipal } from "./policy";

export class TeamAdminError extends Error {
  constructor(
    public readonly code: "forbidden" | "not_found",
    public readonly status: 403 | 404,
  ) {
    super(code);
  }
}

const reportFilters = z.object({
  team: z.union([z.literal(""), z.string().uuid()]).optional(),
  role: z.enum(["", "lead", "member"]).optional(),
});

export class TeamReportFilterError extends Error {
  constructor() {
    super("Choose an existing team and a valid role, or reset the filters.");
  }
}

/** Filters and aggregates run in SQL; one snapshot keeps rows/counts consistent. */
export async function getTeamMembershipReport(actorId: string, input: unknown = {}) {
  const actor = await resolvePrincipal(actorId);
  if (!actor || !canManageMembers(actor)) throw new TeamAdminError("forbidden", 403);
  const parsed = reportFilters.safeParse(input);
  if (!parsed.success) throw new TeamReportFilterError();
  const filters = parsed.data;

  return db.transaction(
    async (tx) => {
      const teams = await tx
        .select({ id: team.id, name: team.name })
        .from(team)
        .orderBy(asc(team.name), asc(team.id));
      if (filters.team && !teams.some((option) => option.id === filters.team)) {
        throw new TeamReportFilterError();
      }
      const where = and(
        isNull(member.archivedAt),
        filters.team ? eq(teamMembership.teamId, filters.team) : undefined,
        filters.role ? eq(teamMembership.role, filters.role) : undefined,
      );
      const rows = await tx
        .select({
          memberId: member.personId,
          memberName: member.displayName,
          teamId: team.id,
          teamName: team.name,
          role: teamMembership.role,
          joinedAt: teamMembership.joinedAt,
        })
        .from(teamMembership)
        .innerJoin(member, eq(member.personId, teamMembership.memberId))
        .innerJoin(team, eq(team.id, teamMembership.teamId))
        .where(where)
        .orderBy(asc(team.name), asc(member.displayName), asc(member.personId));
      const [counts] = await tx
        .select({
          assignments: count(),
          members: countDistinct(teamMembership.memberId),
          leads: sql<number>`count(*) filter (where ${teamMembership.role} = 'lead')`.mapWith(
            Number,
          ),
        })
        .from(teamMembership)
        .innerJoin(member, eq(member.personId, teamMembership.memberId))
        .innerJoin(team, eq(team.id, teamMembership.teamId))
        .where(where);
      if (!counts) throw new Error("Membership report counts unavailable");
      return { teams, rows, counts, filters };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function listTeamAccess(actorId: string) {
  const actor = await resolvePrincipal(actorId);
  if (!actor || !canManageMembers(actor)) throw new TeamAdminError("forbidden", 403);

  const [members, teams, memberships] = await Promise.all([
    db
      .select({
        id: member.personId,
        displayName: member.displayName,
        orgPermission: member.orgPermission,
      })
      .from(member)
      .where(isNull(member.archivedAt))
      .orderBy(asc(member.displayName)),
    db.select({ id: team.id, name: team.name, slug: team.slug }).from(team).orderBy(asc(team.name)),
    db.select().from(teamMembership),
  ]);
  return { members, teams, memberships };
}

/** The actor and target are checked again in the same transaction as the membership write. */
export async function setTeamAccess(
  actorId: string,
  targetMemberId: string,
  teamId: string,
  role: TeamRole | null,
): Promise<void> {
  await db.transaction(async (tx) => {
    const actor = await resolvePrincipal(actorId, tx);
    if (!actor || !canManageMembers(actor)) throw new TeamAdminError("forbidden", 403);

    const [target] = await tx
      .select({ id: member.personId })
      .from(member)
      .where(and(eq(member.personId, targetMemberId), isNull(member.archivedAt)))
      .for("update");
    const [chosenTeam] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!target || !chosenTeam) throw new TeamAdminError("not_found", 404);

    if (role === null) {
      await tx
        .delete(teamMembership)
        .where(and(eq(teamMembership.memberId, targetMemberId), eq(teamMembership.teamId, teamId)));
      return;
    }

    await tx
      .insert(teamMembership)
      .values({ memberId: targetMemberId, teamId, role })
      .onConflictDoUpdate({
        target: [teamMembership.teamId, teamMembership.memberId],
        set: { role },
      });
  });
}
