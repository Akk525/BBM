"use server";

import { getSession } from "@/lib/auth/session";
import {
  archiveContact,
  archiveOpportunity,
  archiveOrganization,
  createContact,
  createOpportunity,
  createOrganization,
  updateContact,
  updateOpportunity,
  updateOpportunityStage,
  updateOrganization,
} from "@/lib/crm/service";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

const uuid = z.string().uuid();
const name = z.string().trim().min(1).max(160);
const description = z.string().trim().max(4000);
const notes = z.string().trim().max(4000);
const opportunityKinds = z.enum([
  "sponsorship",
  "collaboration",
  "workshop",
  "grant",
  "technical_partnership",
  "event",
]);
const opportunityStages = z.enum([
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
]);
const optionalText = z
  .string()
  .trim()
  .max(160)
  .transform((value) => value || null);
const optionalEmail = z
  .string()
  .trim()
  .transform((value) => value || null)
  .pipe(z.string().email().max(254).nullable());
const optionalWebsite = z
  .string()
  .trim()
  .transform((value) => value || null)
  .pipe(
    z
      .string()
      .url()
      .refine((value) => /^https?:\/\//.test(value), "Use an HTTP or HTTPS URL")
      .nullable(),
  );
const optionalDate = z
  .string()
  .trim()
  .transform((value) => value || null)
  .pipe(
    z
      .string()
      .regex(/^\d{4}-\d{2}-\d{2}$/)
      .refine((date) => {
        const parsed = new Date(`${date}T00:00:00Z`);
        return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === date;
      })
      .nullable(),
  );
const optionalOwnerId = z
  .string()
  .trim()
  .transform((value) => value || null)
  .pipe(uuid.nullable());

function value(formData: FormData, key: string): string {
  const raw = formData.get(key);
  return typeof raw === "string" ? raw : "";
}

async function actionMemberId(): Promise<string> {
  assertSameOriginHeaders(await headers());
  const session = await getSession();
  if (!session) redirect("/login");
  return session.memberId;
}

export async function createOrganizationAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z.object({ name, description, website: optionalWebsite }).parse({
    name: value(formData, "name"),
    description: value(formData, "description"),
    website: value(formData, "website"),
  });
  const id = await createOrganization(memberId, input);
  revalidatePath("/organizations");
  redirect(`/organizations/${id}`);
}

export async function createContactAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      organizationId: uuid,
      displayName: name,
      email: optionalEmail,
      title: optionalText,
      notes,
    })
    .parse({
      organizationId: value(formData, "organizationId"),
      displayName: value(formData, "displayName"),
      email: value(formData, "email"),
      title: value(formData, "title"),
      notes: value(formData, "notes"),
    });
  await createContact(memberId, input.organizationId, input);
  revalidatePath(`/organizations/${input.organizationId}`);
}

export async function createOpportunityAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      organizationId: uuid,
      title: name,
      description,
      kind: opportunityKinds,
      notes,
      nextFollowUp: optionalDate,
    })
    .parse({
      organizationId: value(formData, "organizationId"),
      title: value(formData, "title"),
      description: value(formData, "description"),
      kind: value(formData, "kind"),
      notes: value(formData, "notes"),
      nextFollowUp: value(formData, "nextFollowUp"),
    });
  await createOpportunity(memberId, input.organizationId, input);
  revalidatePath(`/organizations/${input.organizationId}`);
  revalidatePath("/deals");
}

export async function updateOpportunityStageAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      opportunityId: uuid,
      stage: opportunityStages,
    })
    .parse({
      opportunityId: value(formData, "opportunityId"),
      stage: value(formData, "stage"),
    });
  const organizationId = await updateOpportunityStage(memberId, input.opportunityId, input.stage);
  revalidatePath(`/organizations/${organizationId}`);
  revalidatePath(`/deals/${input.opportunityId}`);
  revalidatePath("/deals");
}

export async function updateOrganizationAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({ organizationId: uuid, name, description, website: optionalWebsite })
    .parse({
      organizationId: value(formData, "organizationId"),
      name: value(formData, "name"),
      description: value(formData, "description"),
      website: value(formData, "website"),
    });
  await updateOrganization(memberId, input.organizationId, input);
  revalidatePath("/organizations");
  revalidatePath(`/organizations/${input.organizationId}`);
}

export async function archiveOrganizationAction(formData: FormData) {
  const memberId = await actionMemberId();
  const organizationId = uuid.parse(value(formData, "organizationId"));
  await archiveOrganization(memberId, organizationId);
  revalidatePath("/organizations");
  revalidatePath("/deals");
  redirect("/organizations?view=archived");
}

export async function updateContactAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      contactId: uuid,
      displayName: name,
      email: optionalEmail,
      title: optionalText,
      notes,
    })
    .parse({
      contactId: value(formData, "contactId"),
      displayName: value(formData, "displayName"),
      email: value(formData, "email"),
      title: value(formData, "title"),
      notes: value(formData, "notes"),
    });
  const organizationId = await updateContact(memberId, input.contactId, input);
  revalidatePath(`/organizations/${organizationId}`);
}

export async function archiveContactAction(formData: FormData) {
  const memberId = await actionMemberId();
  const contactId = uuid.parse(value(formData, "contactId"));
  const organizationId = await archiveContact(memberId, contactId);
  revalidatePath(`/organizations/${organizationId}`);
}

export async function updateOpportunityAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      opportunityId: uuid,
      title: name,
      description,
      notes,
      kind: opportunityKinds,
      stage: opportunityStages,
      ownerId: optionalOwnerId,
      nextFollowUp: optionalDate,
    })
    .parse({
      opportunityId: value(formData, "opportunityId"),
      title: value(formData, "title"),
      description: value(formData, "description"),
      notes: value(formData, "notes"),
      kind: value(formData, "kind"),
      stage: value(formData, "stage"),
      ownerId: value(formData, "ownerId"),
      nextFollowUp: value(formData, "nextFollowUp"),
    });
  const organizationId = await updateOpportunity(memberId, input.opportunityId, input);
  revalidatePath(`/organizations/${organizationId}`);
  revalidatePath(`/deals/${input.opportunityId}`);
  revalidatePath("/deals");
}

export async function archiveOpportunityAction(formData: FormData) {
  const memberId = await actionMemberId();
  const opportunityId = uuid.parse(value(formData, "opportunityId"));
  const organizationId = await archiveOpportunity(memberId, opportunityId);
  revalidatePath(`/organizations/${organizationId}`);
  revalidatePath("/deals");
  redirect(`/organizations/${organizationId}`);
}
