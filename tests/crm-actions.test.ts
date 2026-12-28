import {
  archiveContactAction,
  archiveOpportunityAction,
  archiveOrganizationAction,
  createContactAction,
  createOpportunityAction,
  createOrganizationAction,
  updateContactAction,
  updateOpportunityAction,
  updateOpportunityStageAction,
  updateOrganizationAction,
} from "@/app/crm-actions";
import { db } from "@/db/client";
import { activity, externalContact, member, opportunity, organization, person } from "@/db/schema";
import { createContact, createOpportunity, createOrganization } from "@/lib/crm/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ actor: "", origin: "" }));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => (auth.actor ? { memberId: auth.actor } : null),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "bum.example.com", origin: auth.origin }),
}));

const form = (values: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(values)) data.set(key, value);
  return data;
};
async function addMember(displayName: string, orgPermission: "administrator" | "member") {
  const [identity] = await db.insert(person).values({ kind: "member" }).returning();
  if (!identity) throw new Error("Missing synthetic identity");
  await db.insert(member).values({ personId: identity.id, displayName, orgPermission });
  return identity.id;
}

describe("CRM form actions", () => {
  let admin: string;
  let ordinary: string;
  let organizationId: string;
  let contactId: string;
  let opportunityId: string;
  const deal = (overrides: Record<string, string> = {}) =>
    form({
      opportunityId,
      title: "Synthetic deal",
      description: "",
      notes: "",
      kind: "sponsorship",
      stage: "prospect",
      ownerId: admin,
      nextFollowUp: "",
      ...overrides,
    });

  beforeEach(async () => {
    await resetDb();
    auth.origin = "https://bum.example.com";
    admin = await addMember("Synthetic administrator", "administrator");
    ordinary = await addMember("Synthetic ordinary member", "member");
    auth.actor = admin;
    organizationId = await createOrganization(admin, {
      name: "Synthetic partner",
      description: "",
      website: null,
    });
    contactId = await createContact(admin, organizationId, {
      displayName: "Synthetic liaison",
      title: null,
      email: null,
      notes: "",
    });
    opportunityId = await createOpportunity(admin, organizationId, {
      title: "Synthetic deal",
      description: "",
      kind: "sponsorship",
      nextFollowUp: null,
    });
  });

  it("says in plain words what to fix, without saving", async () => {
    const before = await db.select().from(activity);
    const contact = { organizationId, displayName: "Liaison", email: "", title: "", notes: "" };
    const cases: [Promise<{ error?: string }>, string][] = [
      [createOrganizationAction({}, form({ name: "   " })), "Enter a name."],
      [
        createOrganizationAction({}, form({ name: "x".repeat(161) })),
        "Keep the name to 160 characters or fewer.",
      ],
      [
        createOrganizationAction({}, form({ name: "Partner", website: "partner" })),
        "Enter a full web address starting with https://, or leave it empty.",
      ],
      [
        createOrganizationAction({}, form({ name: "Partner", website: "javascript:alert(1)" })),
        "Enter a full web address starting with https://, or leave it empty.",
      ],
      [
        createContactAction({}, form({ ...contact, email: "nobody" })),
        "Enter a valid email address, or leave it empty.",
      ],
      [createContactAction({}, form({ ...contact, displayName: "" })), "Enter a name."],
      [updateOpportunityAction({}, deal({ title: " " })), "Enter a title."],
      [
        updateOpportunityAction({}, deal({ nextFollowUp: "2030-02-31" })),
        "Enter a valid follow-up date, or leave it empty.",
      ],
      [
        updateOpportunityAction({}, deal({ ownerId: ordinary })),
        "Choose an owner who has access to organizations and deals.",
      ],
      [
        createOpportunityAction({}, form({ organizationId: "", title: "Deal", kind: "event" })),
        "Choose an organization.",
      ],
    ];
    for (const [result, message] of cases) expect(await result).toEqual({ error: message });
    expect(await db.select().from(activity)).toEqual(before);
  });

  it("refuses every change without write access, a session or the right origin", async () => {
    const attempts = [
      () => createOrganizationAction({}, form({ name: "Blocked" })),
      () => updateOrganizationAction({}, form({ organizationId, name: "Blocked" })),
      () => archiveOrganizationAction({}, form({ organizationId })),
      () => createContactAction({}, form({ organizationId, displayName: "Blocked" })),
      () => updateContactAction({}, form({ contactId, displayName: "Blocked" })),
      () => archiveContactAction({}, form({ contactId })),
      () => createOpportunityAction({}, form({ organizationId, title: "Blocked", kind: "event" })),
      () => updateOpportunityAction({}, deal({ title: "Blocked" })),
      () => updateOpportunityStageAction({}, form({ opportunityId, stage: "active" })),
      () => archiveOpportunityAction({}, form({ opportunityId })),
    ];
    const before = await db.select().from(activity);
    auth.actor = ordinary;
    for (const attempt of attempts)
      expect(await attempt()).toEqual({
        error: "You don't have permission to change organizations and deals.",
      });
    auth.actor = "";
    for (const attempt of attempts)
      expect(await attempt()).toEqual({
        error: "You are signed out. Sign in again in another tab, then save.",
      });
    auth.actor = admin;
    auth.origin = "https://elsewhere.example";
    for (const attempt of attempts) expect((await attempt()).error).toBeTruthy();
    expect(await db.select().from(activity)).toEqual(before);
  });

  it("saves changes, and records only the fields that changed", async () => {
    expect(
      await updateContactAction({}, form({ contactId, displayName: "Synthetic liaison" })),
    ).toEqual({ success: true });
    expect(await updateOpportunityAction({}, deal())).toEqual({ success: true });
    const unchanged = (await db.select().from(activity)).filter((row) => row.verb === "updated");
    expect(unchanged).toEqual([]);

    expect(
      await updateOpportunityAction(
        {},
        deal({ title: "Renamed deal", nextFollowUp: "2030-01-10" }),
      ),
    ).toEqual({ success: true });
    expect(
      await updateOpportunityStageAction({}, form({ opportunityId, stage: "active" })),
    ).toEqual({ success: true });
    const [row] = await db.select().from(opportunity).where(eq(opportunity.id, opportunityId));
    expect(row).toMatchObject({
      title: "Renamed deal",
      nextFollowUp: "2030-01-10",
      stage: "active",
    });
    const edits = (await db.select().from(activity)).filter((entry) => entry.verb === "updated");
    expect(edits.map((entry) => entry.payload.fields)).toEqual([
      ["title", "nextFollowUp"],
      ["stage"],
    ]);
  });

  it("explains when a record was archived meanwhile", async () => {
    expect(await archiveContactAction({}, form({ contactId }))).toEqual({ success: true });
    expect(await updateContactAction({}, form({ contactId, displayName: "Late edit" }))).toEqual({
      error: "This record is no longer available. It may have been archived.",
    });
    const [row] = await db
      .select()
      .from(externalContact)
      .where(eq(externalContact.personId, contactId));
    expect(row?.displayName).toBe("Synthetic liaison");
  });

  it("opens the right page after creating or archiving", async () => {
    await expect(createOrganizationAction({}, form({ name: "New partner" }))).rejects.toThrow(
      "NEXT_REDIRECT",
    );
    expect(await db.select().from(organization)).toHaveLength(2);
    const digest = await archiveOpportunityAction({}, form({ opportunityId })).catch(
      (error: { digest?: string }) => error.digest,
    );
    expect(digest).toContain(`/organizations/${organizationId}`);
    const archived = await archiveOrganizationAction({}, form({ organizationId })).catch(
      (error: { digest?: string }) => error.digest,
    );
    expect(archived).toContain("/organizations?view=archived");
  });
});
