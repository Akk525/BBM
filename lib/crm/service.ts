import { db } from "@/db/client";
import {
  activity,
  externalContact,
  member,
  opportunity,
  organization,
  person,
  team,
  teamMembership,
} from "@/db/schema";
import {
  type PolicyTransaction,
  authorizeCrm,
  canReadCrm,
  getOperationsRole,
  resolvePrincipal,
} from "@/lib/authz/policy";
import { and, asc, desc, eq, gte, isNotNull, isNull, lt, lte, notInArray, sql } from "drizzle-orm";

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

export class CrmInvalidOwnerError extends Error {
  constructor() {
    super("The selected owner does not have CRM access");
  }
}

export class CrmInvalidContactError extends Error {
  constructor() {
    super("The main contact must be an active contact of this organization");
  }
}

async function requireCrmAccess(memberId: string, action: "read" | "write") {
  if (!(await authorizeCrm(memberId, action))) throw new CrmAccessError();
}

async function requireCrmWrite(tx: PolicyTransaction, memberId: string) {
  // Locks the actor's member row, so a concurrent demotion or archival waits for this write.
  if (!(await resolvePrincipal(memberId, tx, true))) throw new CrmAccessError();
  if (!(await authorizeCrm(memberId, "write", tx))) throw new CrmAccessError();
}

type ActivitySubject = "organization" | "external_contact" | "opportunity";

async function recordActivity(
  tx: PolicyTransaction,
  actorId: string,
  organizationId: string,
  subjectType: ActivitySubject,
  subjectId: string,
  verb: "created" | "updated" | "archived" | "followed_up",
  fields: string[] = [],
) {
  await tx.insert(activity).values({
    actorId,
    organizationId,
    subjectType,
    subjectId,
    verb,
    payload: { fields },
  });
}

function changedFields<T extends Record<string, unknown>>(before: T, after: Partial<T>): string[] {
  return Object.entries(after)
    .filter(([field, value]) => value !== before[field])
    .map(([field]) => field);
}

export async function listOrganizations(memberId: string, archived = false) {
  await requireCrmAccess(memberId, "read");
  return db
    .select()
    .from(organization)
    .where(archived ? isNotNull(organization.archivedAt) : isNull(organization.archivedAt))
    .orderBy(asc(organization.name));
}

export async function getOrganizationDetail(memberId: string, organizationId: string) {
  await requireCrmAccess(memberId, "read");
  const [record] = await db.select().from(organization).where(eq(organization.id, organizationId));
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
      .where(eq(opportunity.organizationId, organizationId))
      .orderBy(asc(opportunity.title)),
  ]);
  return { organization: record, contacts, opportunities };
}

/** Active contacts of active organizations, for CRM readers only. */
export async function listContacts(memberId: string) {
  await requireCrmAccess(memberId, "read");
  return db
    .select({
      personId: externalContact.personId,
      displayName: externalContact.displayName,
      title: externalContact.title,
      email: externalContact.email,
      notes: externalContact.notes,
      organizationId: organization.id,
      organizationName: organization.name,
    })
    .from(externalContact)
    .innerJoin(organization, eq(organization.id, externalContact.organizationId))
    .where(and(isNull(externalContact.archivedAt), isNull(organization.archivedAt)))
    .orderBy(asc(externalContact.displayName), asc(externalContact.personId));
}

export async function listCrmOwners(memberId: string) {
  await requireCrmAccess(memberId, "read");
  const [members, operationsMemberships] = await Promise.all([
    db
      .select({
        id: member.personId,
        displayName: member.displayName,
        permission: member.orgPermission,
      })
      .from(member)
      .where(isNull(member.archivedAt))
      .orderBy(asc(member.displayName)),
    db
      .select({ memberId: teamMembership.memberId })
      .from(teamMembership)
      .innerJoin(team, eq(team.id, teamMembership.teamId))
      .where(eq(team.slug, "operations-partnerships")),
  ]);
  const operationsIds = new Set(operationsMemberships.map((row) => row.memberId));
  return members.filter((row) => row.permission !== "member" || operationsIds.has(row.id));
}

export type PipelineFilters = {
  stage?: typeof opportunity.$inferSelect.stage;
  ownerId?: string;
  due?: "overdue" | "next7";
  today?: string;
};

export async function listPipeline(memberId: string, filters: PipelineFilters = {}) {
  await requireCrmAccess(memberId, "read");
  const today = filters.today ?? new Date().toISOString().slice(0, 10);
  const nextWeek = new Date(`${today}T00:00:00Z`);
  nextWeek.setUTCDate(nextWeek.getUTCDate() + 7);
  const end = nextWeek.toISOString().slice(0, 10);
  const where = and(
    isNull(opportunity.archivedAt),
    isNull(organization.archivedAt),
    filters.due ? notInArray(opportunity.stage, ["dormant", "closed"]) : undefined,
    filters.stage ? eq(opportunity.stage, filters.stage) : undefined,
    filters.ownerId ? eq(opportunity.ownerId, filters.ownerId) : undefined,
    filters.due === "overdue"
      ? lt(opportunity.nextFollowUp, today)
      : filters.due === "next7"
        ? and(gte(opportunity.nextFollowUp, today), lte(opportunity.nextFollowUp, end))
        : undefined,
  );
  return db
    .select({
      id: opportunity.id,
      title: opportunity.title,
      kind: opportunity.kind,
      stage: opportunity.stage,
      ownerId: opportunity.ownerId,
      ownerName: member.displayName,
      nextFollowUp: opportunity.nextFollowUp,
      nextStep: opportunity.nextStep,
      organizationId: organization.id,
      organizationName: organization.name,
    })
    .from(opportunity)
    .innerJoin(organization, eq(organization.id, opportunity.organizationId))
    .leftJoin(member, eq(member.personId, opportunity.ownerId))
    .where(where)
    .orderBy(sql`${opportunity.nextFollowUp} NULLS LAST`, asc(opportunity.title));
}

export async function getOpportunityDetail(memberId: string, opportunityId: string) {
  await requireCrmAccess(memberId, "read");
  const [record] = await db
    .select({ opportunity, organization, ownerName: member.displayName })
    .from(opportunity)
    .innerJoin(organization, eq(organization.id, opportunity.organizationId))
    .leftJoin(member, eq(member.personId, opportunity.ownerId))
    .where(eq(opportunity.id, opportunityId));
  if (!record) throw new CrmNotFoundError();
  return record;
}

export async function listCrmActivity(memberId: string, organizationId: string, limit = 30) {
  await requireCrmAccess(memberId, "read");
  const [record] = await db
    .select({ id: organization.id })
    .from(organization)
    .where(eq(organization.id, organizationId));
  if (!record) throw new CrmNotFoundError();
  return db
    .select({
      id: activity.id,
      actorName: member.displayName,
      subjectType: activity.subjectType,
      subjectId: activity.subjectId,
      verb: activity.verb,
      payload: activity.payload,
      occurredAt: activity.occurredAt,
    })
    .from(activity)
    .innerJoin(member, eq(member.personId, activity.actorId))
    .where(eq(activity.organizationId, organizationId))
    .orderBy(desc(activity.occurredAt), desc(activity.id))
    .limit(Math.min(Math.max(limit, 1), 100));
}

export async function listOpportunityActivity(memberId: string, opportunityId: string) {
  await getOpportunityDetail(memberId, opportunityId);
  return db
    .select({
      id: activity.id,
      actorName: member.displayName,
      verb: activity.verb,
      payload: activity.payload,
      occurredAt: activity.occurredAt,
    })
    .from(activity)
    .innerJoin(member, eq(member.personId, activity.actorId))
    .where(and(eq(activity.subjectType, "opportunity"), eq(activity.subjectId, opportunityId)))
    .orderBy(desc(activity.occurredAt), desc(activity.id))
    .limit(30);
}

export async function createOrganization(
  memberId: string,
  input: { name: string; description: string; website: string | null },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [created] = await tx
      .insert(organization)
      .values({ ...input, relationshipOwnerId: memberId })
      .returning({ id: organization.id });
    if (!created) throw new Error("Failed to create organization");
    await recordActivity(tx, memberId, created.id, "organization", created.id, "created");
    return created.id;
  });
}

export async function createContact(
  memberId: string,
  organizationId: string,
  input: { displayName: string; email: string | null; title: string | null; notes?: string },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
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
    await recordActivity(
      tx,
      memberId,
      organizationId,
      "external_contact",
      createdPerson.id,
      "created",
    );
    return createdPerson.id;
  });
}

export async function createOpportunity(
  memberId: string,
  organizationId: string,
  input: {
    title: string;
    description: string;
    notes?: string;
    kind: typeof opportunity.$inferInsert.kind;
    nextFollowUp: string | null;
    nextStep?: string;
  },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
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
    await recordActivity(tx, memberId, organizationId, "opportunity", created.id, "created");
    return created.id;
  });
}

export async function updateOrganization(
  memberId: string,
  organizationId: string,
  input: { name: string; description: string; website: string | null },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select()
      .from(organization)
      .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const fields = changedFields(before, input);
    if (fields.length > 0) {
      await tx.update(organization).set(input).where(eq(organization.id, organizationId));
      await recordActivity(
        tx,
        memberId,
        organizationId,
        "organization",
        organizationId,
        "updated",
        fields,
      );
    }
  });
}

export async function archiveOrganization(memberId: string, organizationId: string) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    await tx
      .update(organization)
      .set({ archivedAt: new Date() })
      .where(eq(organization.id, organizationId));
    await recordActivity(tx, memberId, organizationId, "organization", organizationId, "archived");
  });
}

export async function updateContact(
  memberId: string,
  contactId: string,
  input: { displayName: string; email: string | null; title: string | null; notes: string },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select()
      .from(externalContact)
      .where(and(eq(externalContact.personId, contactId), isNull(externalContact.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    const fields = changedFields(before, input);
    if (fields.length > 0) {
      await tx.update(externalContact).set(input).where(eq(externalContact.personId, contactId));
      await recordActivity(
        tx,
        memberId,
        before.organizationId,
        "external_contact",
        contactId,
        "updated",
        fields,
      );
    }
    return before.organizationId;
  });
}

export async function archiveContact(memberId: string, contactId: string) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select({
        personId: externalContact.personId,
        organizationId: externalContact.organizationId,
      })
      .from(externalContact)
      .where(and(eq(externalContact.personId, contactId), isNull(externalContact.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    await tx
      .update(externalContact)
      .set({ archivedAt: new Date() })
      .where(eq(externalContact.personId, contactId));
    await tx
      .update(organization)
      .set({ mainContactId: null })
      .where(eq(organization.mainContactId, contactId));
    await recordActivity(
      tx,
      memberId,
      before.organizationId,
      "external_contact",
      contactId,
      "archived",
    );
    return before.organizationId;
  });
}

export async function updateOpportunity(
  memberId: string,
  opportunityId: string,
  input: {
    title: string;
    description: string;
    notes: string;
    kind: typeof opportunity.$inferSelect.kind;
    stage: typeof opportunity.$inferSelect.stage;
    ownerId: string | null;
    nextFollowUp: string | null;
    nextStep?: string;
  },
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select()
      .from(opportunity)
      .where(and(eq(opportunity.id, opportunityId), isNull(opportunity.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();

    if (input.ownerId) {
      const owner = await resolvePrincipal(input.ownerId, tx);
      if (!owner || !canReadCrm(owner, await getOperationsRole(input.ownerId, tx))) {
        throw new CrmInvalidOwnerError();
      }
    }
    const fields = changedFields(before, input);
    if (fields.length > 0) {
      await tx.update(opportunity).set(input).where(eq(opportunity.id, opportunityId));
      await recordActivity(
        tx,
        memberId,
        before.organizationId,
        "opportunity",
        opportunityId,
        "updated",
        fields,
      );
    }
    return before.organizationId;
  });
}

export async function archiveOpportunity(memberId: string, opportunityId: string) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select({ organizationId: opportunity.organizationId })
      .from(opportunity)
      .where(and(eq(opportunity.id, opportunityId), isNull(opportunity.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    await tx
      .update(opportunity)
      .set({ archivedAt: new Date() })
      .where(eq(opportunity.id, opportunityId));
    await recordActivity(
      tx,
      memberId,
      before.organizationId,
      "opportunity",
      opportunityId,
      "archived",
    );
    return before.organizationId;
  });
}

export async function updateOpportunityStage(
  memberId: string,
  opportunityId: string,
  stage: typeof opportunity.$inferInsert.stage,
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select()
      .from(opportunity)
      .where(and(eq(opportunity.id, opportunityId), isNull(opportunity.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    if (before.stage === stage) return before.organizationId;
    const [updated] = await tx
      .update(opportunity)
      .set({ stage })
      .where(eq(opportunity.id, opportunityId))
      .returning({ organizationId: opportunity.organizationId });
    if (!updated) throw new CrmNotFoundError();
    await recordActivity(
      tx,
      memberId,
      updated.organizationId,
      "opportunity",
      opportunityId,
      "updated",
      ["stage"],
    );
    return updated.organizationId;
  });
}

/** "I followed up": sets when to do it again, or clears it. Counts even if the date is the same. */
export async function recordFollowUp(
  memberId: string,
  opportunityId: string,
  nextFollowUp: string | null,
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    const [before] = await tx
      .select({ organizationId: opportunity.organizationId })
      .from(opportunity)
      .where(and(eq(opportunity.id, opportunityId), isNull(opportunity.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    const [parent] = await tx
      .select({ id: organization.id })
      .from(organization)
      .where(and(eq(organization.id, before.organizationId), isNull(organization.archivedAt)));
    if (!parent) throw new CrmNotFoundError();
    await tx.update(opportunity).set({ nextFollowUp }).where(eq(opportunity.id, opportunityId));
    await recordActivity(
      tx,
      memberId,
      before.organizationId,
      "opportunity",
      opportunityId,
      "followed_up",
      ["nextFollowUp"],
    );
    return before.organizationId;
  });
}

export async function setMainContact(
  memberId: string,
  organizationId: string,
  contactId: string | null,
) {
  return db.transaction(async (tx) => {
    await requireCrmWrite(tx, memberId);
    // Contact first, then organization: the same order archiveContact takes them in.
    if (contactId) {
      const [contact] = await tx
        .select({ id: externalContact.personId })
        .from(externalContact)
        .where(
          and(
            eq(externalContact.personId, contactId),
            eq(externalContact.organizationId, organizationId),
            isNull(externalContact.archivedAt),
          ),
        )
        .for("update");
      if (!contact) throw new CrmInvalidContactError();
    }
    const [before] = await tx
      .select({ mainContactId: organization.mainContactId })
      .from(organization)
      .where(and(eq(organization.id, organizationId), isNull(organization.archivedAt)))
      .for("update");
    if (!before) throw new CrmNotFoundError();
    if (before.mainContactId === contactId) return organizationId;
    await tx
      .update(organization)
      .set({ mainContactId: contactId })
      .where(eq(organization.id, organizationId));
    await recordActivity(tx, memberId, organizationId, "organization", organizationId, "updated", [
      "mainContactId",
    ]);
    return organizationId;
  });
}
