import { db } from "@/db/client";
import { externalContact, opportunity, organization, person } from "@/db/schema";
import { authorizeCrm } from "@/lib/authz/policy";
import { and, asc, eq, isNull } from "drizzle-orm";

export class CrmAccessError extends Error {
  constructor() {
    super("CRM access denied");
  }
}

export class CrmNotFoundError extends Error {
  constructor() {
    super("Organization not found");
  }
}

async function requireCrmAccess(memberId: string, action: "read" | "write") {
  if (!(await authorizeCrm(memberId, action))) throw new CrmAccessError();
}

export async function listOrganizations(memberId: string) {
  await requireCrmAccess(memberId, "read");
  return db
    .select()
    .from(organization)
    .where(isNull(organization.archivedAt))
    .orderBy(asc(organization.name));
}

export async function getOrganizationDetail(memberId: string, organizationId: string) {
  await requireCrmAccess(memberId, "read");
  const [record] = await db
    .select()
    .from(organization)
    .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)));
  if (!record) throw new CrmNotFoundError();

  const [contacts, opportunities] = await Promise.all([
    db
      .select()
      .from(externalContact)
      .where(eq(externalContact.organizationId, organizationId))
      .orderBy(asc(externalContact.displayName)),
    db
      .select()
      .from(opportunity)
      .where(and(eq(opportunity.organizationId, organizationId), isNull(opportunity.archivedAt)))
      .orderBy(asc(opportunity.title)),
  ]);
  return { organization: record, contacts, opportunities };
}

export async function createOrganization(
  memberId: string,
  input: { name: string; description: string; website: string | null },
) {
  return db.transaction(async (tx) => {
    if (!(await authorizeCrm(memberId, "write", tx))) throw new CrmAccessError();
    const [created] = await tx
      .insert(organization)
      .values({ ...input, relationshipOwnerId: memberId })
      .returning({ id: organization.id });
    if (!created) throw new Error("Failed to create organization");
    return created.id;
  });
}

export async function createContact(
  memberId: string,
  organizationId: string,
  input: { displayName: string; email: string | null; title: string | null },
) {
  return db.transaction(async (tx) => {
    if (!(await authorizeCrm(memberId, "write", tx))) throw new CrmAccessError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();

    const [createdPerson] = await tx
      .insert(person)
      .values({ kind: "external_contact" })
      .returning({ id: person.id });
    if (!createdPerson) throw new Error("Failed to create contact person");
    await tx.insert(externalContact).values({
      personId: createdPerson.id,
      organizationId,
      ...input,
    });
    return createdPerson.id;
  });
}

export async function createOpportunity(
  memberId: string,
  organizationId: string,
  input: {
    title: string;
    description: string;
    kind: typeof opportunity.$inferInsert.kind;
    nextFollowUp: string | null;
  },
) {
  return db.transaction(async (tx) => {
    if (!(await authorizeCrm(memberId, "write", tx))) throw new CrmAccessError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    const [created] = await tx
      .insert(opportunity)
      .values({ ...input, organizationId, ownerId: memberId })
      .returning({ id: opportunity.id });
    if (!created) throw new Error("Failed to create opportunity");
    return created.id;
  });
}

export async function updateOpportunityStage(
  memberId: string,
  opportunityId: string,
  stage: typeof opportunity.$inferInsert.stage,
) {
  return db.transaction(async (tx) => {
    if (!(await authorizeCrm(memberId, "write", tx))) throw new CrmAccessError();
    const [updated] = await tx
      .update(opportunity)
      .set({ stage })
      .where(and(eq(opportunity.id, opportunityId), isNull(opportunity.archivedAt)))
      .returning({ organizationId: opportunity.organizationId });
    if (!updated) throw new CrmNotFoundError();
    return updated.organizationId;
  });
}
