import { db } from "@/db/client";
import {
  externalContact,
  member,
  opportunity,
  organization,
  person,
  project,
  projectMembership,
  team,
  teamMembership,
} from "@/db/schema";
import {
  CrmAccessError,
  CrmInvalidOwnerError,
  CrmNotFoundError,
  archiveContact,
  archiveOpportunity,
  archiveOrganization,
  createContact,
  createOpportunity,
  createOrganization,
  getOpportunityDetail,
  getOrganizationDetail,
  listCrmActivity,
  listOrganizations,
  listPipeline,
  updateContact,
  updateOpportunity,
  updateOpportunityStage,
  updateOrganization,
} from "@/lib/crm/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

async function createMember(displayName: string, role: "lead" | "member" | null) {
  const [created] = await db.insert(person).values({ kind: "member" }).returning({ id: person.id });
  if (!created) throw new Error("Missing member fixture");
  await db.insert(member).values({
    personId: created.id,
    displayName,
    orgPermission: "member",
  });
  if (role) {
    const [operations] = await db
      .select({ id: team.id })
      .from(team)
      .where(eq(team.slug, "operations-partnerships"));
    if (!operations) throw new Error("Missing operations team fixture");
    await db.insert(teamMembership).values({
      teamId: operations.id,
      memberId: created.id,
      role,
    });
  }
  return created.id;
}

describe("CRM service", () => {
  beforeEach(async () => {
    await resetDb();
    await db.insert(team).values({
      name: "Operations / Partnerships",
      slug: "operations-partnerships",
    });
  });

  it("creates and reads organizations, contacts, and opportunities for Operations", async () => {
    const leadId = await createMember("Lead", "lead");
    const readerId = await createMember("Reader", "member");
    const outsiderId = await createMember("Developer", null);

    const organizationId = await createOrganization(leadId, {
      name: "Partner Co",
      description: "Protocol partner",
      website: "https://example.com",
    });
    const contactId = await createContact(leadId, organizationId, {
      displayName: "Partner Person",
      email: "partner@example.com",
      title: "Engineering",
    });
    const opportunityId = await createOpportunity(leadId, organizationId, {
      title: "Workshop",
      description: "Campus session",
      kind: "workshop",
      nextFollowUp: "2026-10-20",
    });

    const contactPerson = await db.select().from(person).where(eq(person.id, contactId));
    expect(contactPerson[0]?.kind).toBe("external_contact");
    const storedContact = await db
      .select()
      .from(externalContact)
      .where(eq(externalContact.personId, contactId));
    expect(storedContact[0]?.organizationId).toBe(organizationId);

    const detail = await getOrganizationDetail(readerId, organizationId);
    expect(detail.organization.name).toBe("Partner Co");
    expect(detail.contacts).toHaveLength(1);
    expect(detail.opportunities[0]?.stage).toBe("prospect");
    expect((await listOrganizations(readerId)).map((row) => row.id)).toEqual([organizationId]);

    expect(await updateOpportunityStage(leadId, opportunityId, "contacted")).toBe(organizationId);
    const [updated] = await db.select().from(opportunity).where(eq(opportunity.id, opportunityId));
    expect(updated?.stage).toBe("contacted");

    await expect(listOrganizations(outsiderId)).rejects.toBeInstanceOf(CrmAccessError);
    await expect(getOrganizationDetail(outsiderId, organizationId)).rejects.toBeInstanceOf(
      CrmAccessError,
    );
    await expect(
      createContact(readerId, organizationId, {
        displayName: "Denied",
        email: null,
        title: null,
      }),
    ).rejects.toBeInstanceOf(CrmAccessError);
    await expect(updateOpportunityStage(readerId, opportunityId, "closed")).rejects.toBeInstanceOf(
      CrmAccessError,
    );
  });

  it("rejects missing organizations and revoked membership without orphan contacts", async () => {
    const leadId = await createMember("Lead", "lead");
    const missingId = "00000000-0000-4000-8000-000000000099";
    await expect(
      createContact(leadId, missingId, { displayName: "Nobody", email: null, title: null }),
    ).rejects.toBeInstanceOf(CrmNotFoundError);
    expect(await db.select().from(externalContact)).toHaveLength(0);

    await db.delete(teamMembership).where(eq(teamMembership.memberId, leadId));
    await expect(
      createOrganization(leadId, { name: "Denied", description: "", website: null }),
    ).rejects.toBeInstanceOf(CrmAccessError);
    expect(await db.select().from(organization)).toHaveLength(0);
  });

  it("runs a follow-up through edits, due filters, activity, and archival", async () => {
    const leadId = await createMember("Lead", "lead");
    const readerId = await createMember("Reader", "member");
    const organizationId = await createOrganization(leadId, {
      name: "Partner Co",
      description: "Prospective partner",
      website: null,
    });
    const contactId = await createContact(leadId, organizationId, {
      displayName: "Avery",
      email: "avery@example.com",
      title: null,
    });
    const opportunityId = await createOpportunity(leadId, organizationId, {
      title: "Workshop",
      description: "",
      kind: "workshop",
      nextFollowUp: "2026-10-01",
    });

    await updateOrganization(leadId, organizationId, {
      name: "Partner Co",
      description: "Active partner conversation",
      website: "https://example.com",
    });
    await updateContact(leadId, contactId, {
      displayName: "Avery Park",
      email: "avery@example.com",
      title: "Engineering",
      notes: "Coordinates the campus team",
    });
    await updateOpportunity(leadId, opportunityId, {
      title: "Campus workshop",
      description: "Plan a session",
      notes: "Confirm room and speaker",
      kind: "workshop",
      stage: "contacted",
      ownerId: readerId,
      nextFollowUp: "2026-10-03",
    });

    const overdue = await listPipeline(readerId, { due: "overdue", today: "2026-10-04" });
    expect(overdue).toMatchObject([
      {
        id: opportunityId,
        ownerId: readerId,
        stage: "contacted",
        organizationName: "Partner Co",
      },
    ]);
    expect(await listPipeline(readerId, { due: "next7", today: "2026-10-04" })).toHaveLength(0);
    expect(await listPipeline(readerId, { stage: "prospect" })).toHaveLength(0);
    expect((await listPipeline(readerId, { ownerId: readerId })).map((row) => row.id)).toEqual([
      opportunityId,
    ]);
    const history = await listCrmActivity(readerId, organizationId);
    expect(history.map((entry) => entry.verb)).toContain("updated");
    expect(history.some((entry) => entry.payload.fields?.includes("nextFollowUp"))).toBe(true);
    expect(history.some((entry) => entry.payload.fields?.includes("ownerId"))).toBe(true);

    await archiveOpportunity(leadId, opportunityId);
    expect(await listPipeline(readerId)).toHaveLength(0);
    expect(
      (await getOpportunityDetail(readerId, opportunityId)).opportunity.archivedAt,
    ).not.toBeNull();
    await archiveContact(leadId, contactId);
    expect(
      (await getOrganizationDetail(readerId, organizationId)).contacts[0]?.archivedAt,
    ).not.toBeNull();
    await archiveOrganization(leadId, organizationId);
    expect(await listOrganizations(readerId)).toHaveLength(0);
    expect((await listOrganizations(readerId, true)).map((row) => row.id)).toEqual([
      organizationId,
    ]);
    expect(
      (await getOrganizationDetail(readerId, organizationId)).organization.archivedAt,
    ).not.toBeNull();
    expect((await listCrmActivity(readerId, organizationId)).map((entry) => entry.verb)).toContain(
      "archived",
    );
    await expect(updateOpportunityStage(leadId, opportunityId, "active")).rejects.toBeInstanceOf(
      CrmNotFoundError,
    );
  });

  it("keeps project-linked CRM records and counts hidden from developers", async () => {
    const leadId = await createMember("Lead", "lead");
    const readerId = await createMember("Reader", "member");
    const developerId = await createMember("Developer", null);
    const organizationId = await createOrganization(leadId, {
      name: "Hidden Partner",
      description: "Confidential",
      website: null,
    });
    const opportunityId = await createOpportunity(leadId, organizationId, {
      title: "Sponsorship",
      description: "",
      kind: "sponsorship",
      nextFollowUp: "2026-10-10",
    });
    const [linkedProject] = await db
      .insert(project)
      .values({ name: "Integration", type: "development" })
      .returning();
    if (!linkedProject) throw new Error("Missing project fixture");
    await db.insert(projectMembership).values({
      projectId: linkedProject.id,
      memberId: developerId,
      role: "lead",
    });

    await expect(getOrganizationDetail(developerId, organizationId)).rejects.toBeInstanceOf(
      CrmAccessError,
    );
    await expect(getOpportunityDetail(developerId, opportunityId)).rejects.toBeInstanceOf(
      CrmAccessError,
    );
    await expect(listOrganizations(developerId)).rejects.toBeInstanceOf(CrmAccessError);
    await expect(listPipeline(developerId)).rejects.toBeInstanceOf(CrmAccessError);
    await expect(listCrmActivity(developerId, organizationId)).rejects.toBeInstanceOf(
      CrmAccessError,
    );
    await expect(
      updateOpportunity(readerId, opportunityId, {
        title: "Sponsorship",
        description: "",
        notes: "",
        kind: "sponsorship",
        stage: "prospect",
        ownerId: readerId,
        nextFollowUp: "2026-10-10",
      }),
    ).rejects.toBeInstanceOf(CrmAccessError);
    await expect(
      updateOpportunity(leadId, opportunityId, {
        title: "Sponsorship",
        description: "",
        notes: "",
        kind: "sponsorship",
        stage: "prospect",
        ownerId: developerId,
        nextFollowUp: "2026-10-10",
      }),
    ).rejects.toBeInstanceOf(CrmInvalidOwnerError);
  });
});
