"use server";

import { getSession } from "@/lib/auth/session";
import {
  createContact,
  createOpportunity,
  createOrganization,
  updateOpportunityStage,
} from "@/lib/crm/service";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

const uuid = z.string().uuid();
const name = z.string().trim().min(1).max(160);
const description = z.string().trim().max(4000);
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
      .nullable(),
  );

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
  revalidatePath("/crm");
  redirect(`/crm/${id}`);
}

export async function createContactAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({ organizationId: uuid, displayName: name, email: optionalEmail, title: optionalText })
    .parse({
      organizationId: value(formData, "organizationId"),
      displayName: value(formData, "displayName"),
      email: value(formData, "email"),
      title: value(formData, "title"),
    });
  await createContact(memberId, input.organizationId, input);
  revalidatePath(`/crm/${input.organizationId}`);
}

export async function createOpportunityAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      organizationId: uuid,
      title: name,
      description,
      kind: z.enum([
        "sponsorship",
        "collaboration",
        "workshop",
        "grant",
        "technical_partnership",
        "event",
      ]),
      nextFollowUp: optionalDate,
    })
    .parse({
      organizationId: value(formData, "organizationId"),
      title: value(formData, "title"),
      description: value(formData, "description"),
      kind: value(formData, "kind"),
      nextFollowUp: value(formData, "nextFollowUp"),
    });
  await createOpportunity(memberId, input.organizationId, input);
  revalidatePath(`/crm/${input.organizationId}`);
}

export async function updateOpportunityStageAction(formData: FormData) {
  const memberId = await actionMemberId();
  const input = z
    .object({
      opportunityId: uuid,
      stage: z.enum([
        "prospect",
        "contacted",
        "meeting",
        "pitching",
        "negotiating",
        "active",
        "dormant",
        "closed",
      ]),
    })
    .parse({
      opportunityId: value(formData, "opportunityId"),
      stage: value(formData, "stage"),
    });
  const organizationId = await updateOpportunityStage(memberId, input.opportunityId, input.stage);
  revalidatePath(`/crm/${organizationId}`);
}
