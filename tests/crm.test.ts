import { db } from "@/db/client";
import {
  externalContact,
  member,
  opportunity,
  organization,
  person,
  team,
  teamMembership,
} from "@/db/schema";
import {
  CrmAccessError,
  CrmNotFoundError,
  createContact,
  createOpportunity,
  createOrganization,
  getOrganizationDetail,
  listOrganizations,
  updateOpportunityStage,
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
});
