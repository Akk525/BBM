import { db } from "@/db/client";
import { member, team, teamMembership } from "@/db/schema";
import { and, asc, eq, isNull } from "drizzle-orm";
import { type TeamRole, canManageMembers, resolvePrincipal } from "./policy";

export class TeamAdminError extends Error {
  constructor(
    public readonly code: "forbidden" | "not_found",
    public readonly status: 403 | 404,
  ) {
    super(code);
  }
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
