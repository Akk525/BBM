import { db } from "@/db/client";
import { member, projectTask, team, teamMembership, walletIdentity } from "@/db/schema";
import { shareAdministratorSet } from "@/lib/authz/administrator-set";
import { OPERATIONS_TEAM_SLUG } from "@/lib/authz/board";
import { captureTeamMembershipChange } from "@/lib/progression/capture";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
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
      const roles = await tx.execute<{ role: TeamRole }>(
        sql`select unnest(enum_range(NULL::team_role)) as role`,
      );
      return { teams, rows, counts, filters, roles: roles.rows.map((entry) => entry.role) };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function listTeamAccess(actorId: string) {
  const actor = await resolvePrincipal(actorId);
  if (!actor || !canManageMembers(actor)) throw new TeamAdminError("forbidden", 403);

  const [members, teams, memberships, wallets] = await Promise.all([
    db
      .select({
        id: member.personId,
        displayName: member.displayName,
        orgPermission: member.orgPermission,
      })
      .from(member)
      .where(isNull(member.archivedAt))
      .orderBy(asc(member.displayName)),
    db
      .select({ id: team.id, name: team.name, slug: team.slug, description: team.description })
      .from(team)
      .orderBy(asc(team.name)),
    db.select().from(teamMembership),
    db
      .select({ memberId: walletIdentity.memberId, address: walletIdentity.address })
      .from(walletIdentity)
      .innerJoin(member, eq(member.personId, walletIdentity.memberId))
      .where(isNull(member.archivedAt)),
  ]);
  return {
    members: members.map((entry) => ({
      ...entry,
      wallets: wallets
        .filter((wallet) => wallet.memberId === entry.id)
        .map((wallet) => wallet.address),
    })),
    teams,
    memberships,
  };
}

/**
 * The actor and target are checked in the same transaction as the membership write, and the
 * actor's administrator authority is confirmed again at commit time under the shared
 * administrator-set lock (this writer captures organizational history).
 */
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
      .select({ id: member.personId, orgPermission: member.orgPermission })
      .from(member)
      .where(and(eq(member.personId, targetMemberId), isNull(member.archivedAt)))
      .for("update");
    const [chosenTeam] = await tx
      .select({ id: team.id, slug: team.slug })
      .from(team)
      .where(eq(team.id, teamId));
    if (!target || !chosenTeam) throw new TeamAdminError("not_found", 404);
    // Read under the target member lock so history capture sees the authoritative previous role.
    const [current] = await tx
      .select({ role: teamMembership.role })
      .from(teamMembership)
      .where(and(eq(teamMembership.memberId, targetMemberId), eq(teamMembership.teamId, teamId)));
    const previous = current?.role ?? null;
    const recordChange = async () => {
      await captureTeamMembershipChange(tx, actorId, targetMemberId, teamId, previous, role);
      if (previous !== role)
        await recordWorkspaceActivity(
          tx,
          actorId,
          "member",
          targetMemberId,
          "history.team.membership_changed",
          {
            teamId: { previous: teamId, next: teamId },
            role: { previous, next: role },
          },
        );
    };

    // Commit-time authority (lib/progression/locks.ts): after the last row-touching statement.
    const confirmAuthority = async () => {
      await shareAdministratorSet(tx);
      const confirmed = await resolvePrincipal(actorId, tx);
      if (!confirmed || !canManageMembers(confirmed)) throw new TeamAdminError("forbidden", 403);
    };

    if (role === null) {
      await tx
        .delete(teamMembership)
        .where(and(eq(teamMembership.memberId, targetMemberId), eq(teamMembership.teamId, teamId)));
      await recordChange();
      const cleared = await tx
        .update(projectTask)
        .set({
          assigneeId: null,
          updatedAt: sql`greatest(clock_timestamp(), ${projectTask.updatedAt} + interval '1 millisecond')`,
        })
        .where(
          and(
            eq(projectTask.teamId, teamId),
            eq(projectTask.assigneeId, targetMemberId),
            isNull(projectTask.projectId),
            chosenTeam.slug === OPERATIONS_TEAM_SLUG && target.orgPermission === "member"
              ? sql`${projectTask.boardVisibility} is distinct from 'restricted'`
              : undefined,
          ),
        )
        .returning({ id: projectTask.id });
      for (const task of cleared)
        await recordWorkspaceActivity(tx, actorId, "task", task.id, "assignee_cleared", {
          assigneeId: { previous: targetMemberId, next: null },
        });
      await confirmAuthority();
      return;
    }

    await tx
      .insert(teamMembership)
      .values({ memberId: targetMemberId, teamId, role })
      .onConflictDoUpdate({
        target: [teamMembership.teamId, teamMembership.memberId],
        set: { role },
      });
    await recordChange();
    await confirmAuthority();
  });
}
