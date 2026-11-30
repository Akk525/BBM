import { db } from "@/db/client";
import {
  member,
  opportunity,
  organization,
  project,
  projectOpportunity,
  projectOrganization,
  projectOrganizationType,
  team,
  teamMembership,
} from "@/db/schema";
import {
  type PolicyTransaction,
  authorizeProjectMutation,
  canEditProject,
  canReadCrm,
  canWriteCrm,
  getOperationsRole,
  getProjectRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { recordWorkspaceActivity } from "./audit";
import { WorkspaceAccessError } from "./service";

const uuid = z.string().uuid();
const relationshipType = z.enum(projectOrganizationType.enumValues);
export type ProjectRelationshipType = z.infer<typeof relationshipType>;
export class ProjectRelationshipError extends Error {}

// Project -> active actor -> Operations grant -> CRM record. Project membership
// commands and administrative Operations revocations use the same lock boundaries.
async function authorizeLink(tx: PolicyTransaction, actorId: string, projectId: string) {
  if (!(await authorizeProjectMutation(tx, actorId, projectId, "edit_project")))
    throw new WorkspaceAccessError();
  const principal = await resolvePrincipal(actorId, tx, true);
  const [operations] = await tx
    .select({ role: teamMembership.role })
    .from(teamMembership)
    .innerJoin(team, eq(team.id, teamMembership.teamId))
    .where(and(eq(teamMembership.memberId, actorId), eq(team.slug, "operations-partnerships")))
    .for("share", { of: teamMembership });
  if (!principal || !canWriteCrm(principal, operations?.role ?? null))
    throw new WorkspaceAccessError();
}
async function lockOrganization(tx: PolicyTransaction, organizationId: string, active: boolean) {
  const [row] = await tx
    .select({ id: organization.id })
    .from(organization)
    .where(
      and(
        eq(organization.id, organizationId),
        active ? isNull(organization.archivedAt) : undefined,
      ),
    )
    .for("share");
  if (!row) throw new ProjectRelationshipError("Relationship record is unavailable.");
}
async function lockOpportunity(tx: PolicyTransaction, opportunityId: string, active: boolean) {
  const [row] = await tx
    .select({ organizationId: opportunity.organizationId })
    .from(opportunity)
    .where(
      and(eq(opportunity.id, opportunityId), active ? isNull(opportunity.archivedAt) : undefined),
    )
    .for("share");
  if (!row) throw new ProjectRelationshipError("Relationship record is unavailable.");
  await lockOrganization(tx, row.organizationId, active);
}

export async function linkProjectOrganization(
  actorId: string,
  projectId: string,
  organizationId: string,
  type: ProjectRelationshipType,
) {
  uuid.parse(projectId);
  uuid.parse(organizationId);
  relationshipType.parse(type);
  await db.transaction(async (tx) => {
    await authorizeLink(tx, actorId, projectId);
    await lockOrganization(tx, organizationId, true);
    const rows = await tx
      .insert(projectOrganization)
      .values({
        projectId,
        organizationId,
        relationshipType: type,
        createdBy: actorId,
        updatedBy: actorId,
      })
      .onConflictDoNothing()
      .returning();
    if (!rows.length)
      throw new ProjectRelationshipError("This organization relationship already exists.");
    await recordWorkspaceActivity(tx, actorId, "project", projectId, "organization_linked", {
      organizationId: { previous: null, next: organizationId },
      relationshipType: { previous: null, next: type },
    });
  });
}
export async function changeProjectOrganizationType(
  actorId: string,
  projectId: string,
  organizationId: string,
  previous: ProjectRelationshipType,
  next: ProjectRelationshipType,
) {
  uuid.parse(projectId);
  uuid.parse(organizationId);
  relationshipType.parse(previous);
  relationshipType.parse(next);
  await db.transaction(async (tx) => {
    await authorizeLink(tx, actorId, projectId);
    await lockOrganization(tx, organizationId, true);
    const where = and(
      eq(projectOrganization.projectId, projectId),
      eq(projectOrganization.organizationId, organizationId),
    );
    const rows = await tx.select().from(projectOrganization).where(where);
    if (!rows.some((r) => r.relationshipType === previous))
      throw new ProjectRelationshipError("Relationship changed. Refresh and try again.");
    if (previous === next) return;
    if (rows.some((r) => r.relationshipType === next))
      throw new ProjectRelationshipError("This organization relationship already exists.");
    await tx
      .update(projectOrganization)
      .set({ relationshipType: next, updatedBy: actorId, updatedAt: sql`clock_timestamp()` })
      .where(and(where, eq(projectOrganization.relationshipType, previous)));
    await recordWorkspaceActivity(
      tx,
      actorId,
      "project",
      projectId,
      "organization_relationship_changed",
      {
        organizationId: { previous: organizationId, next: organizationId },
        relationshipType: { previous, next },
      },
    );
  });
}
export async function unlinkProjectOrganization(
  actorId: string,
  projectId: string,
  organizationId: string,
  type: ProjectRelationshipType,
) {
  uuid.parse(projectId);
  uuid.parse(organizationId);
  relationshipType.parse(type);
  await db.transaction(async (tx) => {
    await authorizeLink(tx, actorId, projectId);
    await lockOrganization(tx, organizationId, false);
    const rows = await tx
      .delete(projectOrganization)
      .where(
        and(
          eq(projectOrganization.projectId, projectId),
          eq(projectOrganization.organizationId, organizationId),
          eq(projectOrganization.relationshipType, type),
        ),
      )
      .returning();
    if (!rows.length)
      throw new ProjectRelationshipError("Relationship changed. Refresh and try again.");
    await recordWorkspaceActivity(tx, actorId, "project", projectId, "organization_unlinked", {
      organizationId: { previous: organizationId, next: null },
      relationshipType: { previous: type, next: null },
    });
  });
}
export async function linkProjectOpportunity(
  actorId: string,
  projectId: string,
  opportunityId: string,
) {
  uuid.parse(projectId);
  uuid.parse(opportunityId);
  await db.transaction(async (tx) => {
    await authorizeLink(tx, actorId, projectId);
    await lockOpportunity(tx, opportunityId, true);
    const rows = await tx
      .insert(projectOpportunity)
      .values({ projectId, opportunityId, createdBy: actorId })
      .onConflictDoNothing()
      .returning();
    if (!rows.length)
      throw new ProjectRelationshipError("This opportunity relationship already exists.");
    await recordWorkspaceActivity(tx, actorId, "project", projectId, "opportunity_linked", {
      opportunityId: { previous: null, next: opportunityId },
    });
  });
}
export async function unlinkProjectOpportunity(
  actorId: string,
  projectId: string,
  opportunityId: string,
) {
  uuid.parse(projectId);
  uuid.parse(opportunityId);
  await db.transaction(async (tx) => {
    await authorizeLink(tx, actorId, projectId);
    await lockOpportunity(tx, opportunityId, false);
    const rows = await tx
      .delete(projectOpportunity)
      .where(
        and(
          eq(projectOpportunity.projectId, projectId),
          eq(projectOpportunity.opportunityId, opportunityId),
        ),
      )
      .returning();
    if (!rows.length)
      throw new ProjectRelationshipError("Relationship changed. Refresh and try again.");
    await recordWorkspaceActivity(tx, actorId, "project", projectId, "opportunity_unlinked", {
      opportunityId: { previous: opportunityId, next: null },
    });
  });
}

// No association IDs, counts, choices or projections are returned without CRM read
// access. A fresh, consistent authorization snapshot precedes each traversal.
export async function getProjectRelationships(actorId: string, projectId: string) {
  uuid.parse(projectId);
  return db.transaction(
    async (tx) => {
      const principal = await resolvePrincipal(actorId, tx);
      if (!principal) throw new WorkspaceAccessError();
      const [visible] = await tx
        .select({ archivedAt: project.archivedAt })
        .from(project)
        .where(and(eq(project.id, projectId), scopeReadableProjects(principal)));
      if (!visible) throw new WorkspaceAccessError();
      const ops = await getOperationsRole(actorId, tx);
      if (!canReadCrm(principal, ops)) return null;
      const canManage =
        !visible.archivedAt &&
        canEditProject(principal, await getProjectRole(actorId, projectId, tx)) &&
        canWriteCrm(principal, ops);
      const organizations = await tx
        .select({
          id: organization.id,
          name: organization.name,
          relationshipType: projectOrganization.relationshipType,
          ownerName: member.displayName,
          archivedAt: organization.archivedAt,
        })
        .from(projectOrganization)
        .innerJoin(organization, eq(organization.id, projectOrganization.organizationId))
        .leftJoin(member, eq(member.personId, organization.relationshipOwnerId))
        .where(eq(projectOrganization.projectId, projectId))
        .orderBy(asc(organization.name), asc(projectOrganization.relationshipType));
      const opportunities = await tx
        .select({
          id: opportunity.id,
          title: opportunity.title,
          organizationName: organization.name,
          stage: opportunity.stage,
          ownerName: member.displayName,
          nextFollowUp: opportunity.nextFollowUp,
          archivedAt: opportunity.archivedAt,
          organizationArchivedAt: organization.archivedAt,
        })
        .from(projectOpportunity)
        .innerJoin(opportunity, eq(opportunity.id, projectOpportunity.opportunityId))
        .innerJoin(organization, eq(organization.id, opportunity.organizationId))
        .leftJoin(member, eq(member.personId, opportunity.ownerId))
        .where(eq(projectOpportunity.projectId, projectId))
        .orderBy(asc(opportunity.title));
      const organizationChoices = canManage
        ? await tx
            .select({ id: organization.id, name: organization.name })
            .from(organization)
            .where(isNull(organization.archivedAt))
            .orderBy(asc(organization.name))
        : [];
      const opportunityChoices = canManage
        ? await tx
            .select({
              id: opportunity.id,
              name: opportunity.title,
              organizationName: organization.name,
            })
            .from(opportunity)
            .innerJoin(organization, eq(organization.id, opportunity.organizationId))
            .where(and(isNull(opportunity.archivedAt), isNull(organization.archivedAt)))
            .orderBy(asc(opportunity.title))
        : [];
      return { canManage, organizations, opportunities, organizationChoices, opportunityChoices };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}

export async function getCrmRelatedProjects(
  actorId: string,
  kind: "organization" | "opportunity",
  id: string,
) {
  uuid.parse(id);
  z.enum(["organization", "opportunity"]).parse(kind);
  return db.transaction(
    async (tx) => {
      const principal = await resolvePrincipal(actorId, tx);
      if (!principal || !canReadCrm(principal, await getOperationsRole(actorId, tx)))
        throw new WorkspaceAccessError();
      const [target] =
        kind === "organization"
          ? await tx
              .select({ id: organization.id })
              .from(organization)
              .where(eq(organization.id, id))
          : await tx.select({ id: opportunity.id }).from(opportunity).where(eq(opportunity.id, id));
      if (!target) throw new WorkspaceAccessError();
      const organizations =
        kind === "organization"
          ? await tx
              .select({
                id: project.id,
                name: project.name,
                status: project.status,
                relationshipType: projectOrganization.relationshipType,
              })
              .from(projectOrganization)
              .innerJoin(project, eq(project.id, projectOrganization.projectId))
              .where(
                and(eq(projectOrganization.organizationId, id), scopeReadableProjects(principal)),
              )
              .orderBy(asc(project.name))
          : [];
      const opportunities = await tx
        .select({
          id: project.id,
          name: project.name,
          status: project.status,
          opportunityId: opportunity.id,
          opportunityTitle: opportunity.title,
        })
        .from(projectOpportunity)
        .innerJoin(project, eq(project.id, projectOpportunity.projectId))
        .innerJoin(opportunity, eq(opportunity.id, projectOpportunity.opportunityId))
        .where(
          and(
            kind === "organization" ? eq(opportunity.organizationId, id) : eq(opportunity.id, id),
            scopeReadableProjects(principal),
          ),
        )
        .orderBy(asc(project.name));
      return { organizations, opportunities };
    },
    { isolationLevel: "repeatable read", accessMode: "read only" },
  );
}
