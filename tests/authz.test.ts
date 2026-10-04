import { db } from "@/db/client";
import { member, person, project, projectMembership, team, teamMembership } from "@/db/schema";
import { authorizeApiProject } from "@/lib/authz/guards";
import {
  authorizeCrm,
  authorizeProjectMutation,
  canEditProjectTasks,
  canManageMembers,
  getReadableProject,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

async function createMember(
  displayName: string,
  orgPermission: "administrator" | "leadership" | "member" = "member",
) {
  const [created] = await db.insert(person).values({ kind: "member" }).returning({ id: person.id });
  if (!created) throw new Error("Failed to create member fixture");
  await db.insert(member).values({ personId: created.id, displayName, orgPermission });
  return created.id;
}

describe("authorization policy", () => {
  beforeEach(resetDb);

  it("restricts project lists in SQL by explicit membership", async () => {
    const administratorId = await createMember("Admin", "administrator");
    const leadershipId = await createMember("Board", "leadership");
    const developerId = await createMember("Developer");
    const otherId = await createMember("Other");
    const [development] = await db
      .insert(team)
      .values({ name: "Development", slug: "development" })
      .returning();
    if (!development) throw new Error("Failed to create team fixture");
    await db.insert(teamMembership).values({ teamId: development.id, memberId: developerId });
    const projects = await db
      .insert(project)
      .values([
        { name: "Visible", type: "development", teamId: development.id },
        { name: "Hidden", type: "development", teamId: development.id },
      ])
      .returning();
    const [visible, hidden] = projects;
    if (!visible || !hidden) throw new Error("Failed to create project fixture");
    await db.insert(projectMembership).values({
      projectId: visible.id,
      memberId: developerId,
      role: "viewer",
    });

    const developer = await resolvePrincipal(developerId);
    const other = await resolvePrincipal(otherId);
    const leadership = await resolvePrincipal(leadershipId);
    const administrator = await resolvePrincipal(administratorId);
    if (!developer || !other || !leadership || !administrator) throw new Error("Missing principal");

    const developerProjects = await db
      .select({ id: project.id })
      .from(project)
      .where(scopeReadableProjects(developer));
    expect(developerProjects).toEqual([{ id: visible.id }]);
    expect(await getReadableProject(developer, hidden.id)).toBeNull();
    expect(await getReadableProject(other, visible.id)).toBeNull();
    expect(await getReadableProject(leadership, hidden.id)).not.toBeNull();
    expect(await getReadableProject(administrator, hidden.id)).not.toBeNull();
    expect(canManageMembers(developer)).toBe(false);
    expect(canManageMembers(administrator)).toBe(true);
    expect(canEditProjectTasks(developer, "viewer")).toBe(false);
    expect(canEditProjectTasks(developer, "contributor")).toBe(true);
    const forbidden = await authorizeApiProject(developer, visible.id, "edit_tasks");
    const hiddenResponse = await authorizeApiProject(other, visible.id, "read");
    expect(forbidden.response?.status).toBe(403);
    expect(hiddenResponse.response?.status).toBe(404);
  });

  it("does not turn project membership into Operations/Partnerships access", async () => {
    const developerId = await createMember("Developer");
    const operatorId = await createMember("Operator");
    const leadId = await createMember("Operations lead");
    const [operations] = await db
      .insert(team)
      .values({ name: "Operations / Partnerships", slug: "operations-partnerships" })
      .returning();
    if (!operations) throw new Error("Failed to create operations team fixture");
    const [linkedProject] = await db
      .insert(project)
      .values({ name: "Partner integration", type: "operations", teamId: operations.id })
      .returning();
    if (!linkedProject) throw new Error("Failed to create project fixture");
    await db.insert(projectMembership).values({
      projectId: linkedProject.id,
      memberId: developerId,
      role: "lead",
    });
    await db.insert(teamMembership).values([
      { teamId: operations.id, memberId: operatorId, role: "member" },
      { teamId: operations.id, memberId: leadId, role: "lead" },
    ]);

    expect(await authorizeCrm(developerId, "read")).toBe(false);
    expect(await authorizeCrm(developerId, "write")).toBe(false);
    expect(await authorizeCrm(operatorId, "read")).toBe(true);
    expect(await authorizeCrm(operatorId, "write")).toBe(false);
    expect(await authorizeCrm(leadId, "write")).toBe(true);

    await db.delete(teamMembership).where(eq(teamMembership.memberId, operatorId));
    expect(await authorizeCrm(operatorId, "read")).toBe(false);

    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, leadId));
    expect(await authorizeCrm(leadId, "read")).toBe(false);
  });

  it("rechecks live project grants inside a mutation transaction", async () => {
    const contributorId = await createMember("Contributor");
    const [target] = await db
      .insert(project)
      .values({ name: "CRM", type: "operations" })
      .returning();
    if (!target) throw new Error("Failed to create project fixture");
    await db.insert(projectMembership).values({
      projectId: target.id,
      memberId: contributorId,
      role: "contributor",
    });

    expect(
      await db.transaction((tx) =>
        authorizeProjectMutation(tx, contributorId, target.id, "edit_tasks"),
      ),
    ).toBe(true);
    expect(
      await db.transaction((tx) =>
        authorizeProjectMutation(tx, contributorId, target.id, "manage_members"),
      ),
    ).toBe(false);

    await db.delete(projectMembership).where(eq(projectMembership.memberId, contributorId));
    expect(
      await db.transaction((tx) =>
        authorizeProjectMutation(tx, contributorId, target.id, "edit_tasks"),
      ),
    ).toBe(false);
  });
});
