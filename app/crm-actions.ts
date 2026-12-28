"use server";

import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { DEAL_KINDS, DEAL_STAGES } from "@/lib/crm/presentation";
import {
  CrmAccessError,
  CrmInvalidContactError,
  CrmInvalidOwnerError,
  CrmNotFoundError,
  archiveContact,
  archiveOpportunity,
  archiveOrganization,
  createContact,
  createOpportunity,
  createOrganization,
  recordFollowUp,
  setMainContact,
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

const UNAVAILABLE = "This record is no longer available. It may have been archived.";
const recordId = z.string().uuid(UNAVAILABLE);
const required = (field: string) =>
  z
    .string()
    .trim()
    .min(1, `Enter a ${field}.`)
    .max(160, `Keep the ${field} to 160 characters or fewer.`);
const longText = (field: string) =>
  z.string().trim().max(4000, `Keep the ${field} to 4,000 characters or fewer.`);
const optional = z
  .string()
  .trim()
  .transform((value) => value || null);

const EMAIL = "Enter a valid email address, or leave it empty.";
const WEBSITE = "Enter a full web address starting with https://, or leave it empty.";
const FOLLOW_UP = "Enter a valid follow-up date, or leave it empty.";
const realDate = (value: string) => {
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
};

const organizationInput = z.object({
  name: required("name"),
  description: longText("description"),
  website: optional.pipe(
    z
      .string()
      .url(WEBSITE)
      .refine((value) => /^https?:\/\//.test(value), WEBSITE)
      .nullable(),
  ),
});
const contactInput = z.object({
  displayName: required("name"),
  title: optional.pipe(
    z.string().max(160, "Keep the title to 160 characters or fewer.").nullable(),
  ),
  email: optional.pipe(z.string().email(EMAIL).max(254, EMAIL).nullable()),
  notes: longText("notes"),
});
const followUpDate = optional.pipe(
  z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, FOLLOW_UP)
    .refine(realDate, FOLLOW_UP)
    .nullable(),
);
const dealInput = z.object({
  title: required("title"),
  description: longText("description"),
  notes: longText("notes"),
  kind: z.enum(DEAL_KINDS, { message: "Choose a type." }),
  nextFollowUp: followUpDate,
  // Absent on forms that do not show it, so saving those never empties it.
  nextStep: z.string().trim().max(200, "Keep the next step to 200 characters or fewer.").optional(),
});
const stage = z.enum(DEAL_STAGES, { message: "Choose a stage." });
const dealUpdate = dealInput.extend({
  stage,
  ownerId: optional.pipe(z.string().uuid("Choose an owner from the list.").nullable()),
});

class SignedOutError extends Error {}

function explain(error: unknown): string {
  if (error instanceof z.ZodError) return error.issues[0]?.message ?? "Check the form values.";
  if (error instanceof SignedOutError)
    return "You are signed out. Sign in again in another tab, then save.";
  if (error instanceof CrmAccessError)
    return "You don't have permission to change organizations and deals.";
  if (error instanceof CrmInvalidOwnerError)
    return "Choose an owner who has access to organizations and deals.";
  if (error instanceof CrmInvalidContactError)
    return "Choose an active contact at this organization.";
  if (error instanceof CrmNotFoundError) return UNAVAILABLE;
  return "Could not save this record. Try again.";
}

/** Thin adapter: permission checks and audit live in the service. */
async function perform(
  form: FormData,
  write: (memberId: string, fields: Record<string, string>) => Promise<string>,
  destination?: (id: string) => string,
): Promise<FormResult> {
  let id: string;
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new SignedOutError();
    const fields: Record<string, string> = {
      name: "",
      displayName: "",
      title: "",
      description: "",
      website: "",
      email: "",
      notes: "",
      nextFollowUp: "",
      ownerId: "",
    };
    for (const [key, value] of form) if (typeof value === "string") fields[key] = value;
    id = await write(session.memberId, fields);
  } catch (error) {
    return { error: explain(error) };
  }
  // Organizations and deals also appear on Home, My Work and linked projects.
  revalidatePath("/", "layout");
  if (destination) redirect(destination(id));
  return { success: true };
}

export async function createOrganizationAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member, fields) => createOrganization(member, organizationInput.parse(fields)),
    (id) => `/organizations/${id}`,
  );
}
export async function updateOrganizationAction(_: FormResult, form: FormData) {
  return perform(form, async (member, fields) => {
    const id = recordId.parse(fields.organizationId);
    await updateOrganization(member, id, organizationInput.parse(fields));
    return id;
  });
}
export async function archiveOrganizationAction(_: FormResult, form: FormData) {
  return perform(
    form,
    async (member, fields) => {
      const id = recordId.parse(fields.organizationId);
      await archiveOrganization(member, id);
      return id;
    },
    () => "/organizations?view=archived",
  );
}

export async function createContactAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    createContact(member, recordId.parse(fields.organizationId), contactInput.parse(fields)),
  );
}
export async function updateContactAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    updateContact(member, recordId.parse(fields.contactId), contactInput.parse(fields)),
  );
}
export async function archiveContactAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    archiveContact(member, recordId.parse(fields.contactId)),
  );
}

export async function createOpportunityAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    createOpportunity(
      member,
      z.string().uuid("Choose an organization.").parse(fields.organizationId),
      dealInput.parse(fields),
    ),
  );
}
export async function updateOpportunityAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    updateOpportunity(member, recordId.parse(fields.opportunityId), dealUpdate.parse(fields)),
  );
}
export async function updateOpportunityStageAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    updateOpportunityStage(member, recordId.parse(fields.opportunityId), stage.parse(fields.stage)),
  );
}
export async function followUpAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    recordFollowUp(
      member,
      recordId.parse(fields.opportunityId),
      followUpDate.parse(fields.nextFollowUp),
    ),
  );
}
export async function setMainContactAction(_: FormResult, form: FormData) {
  return perform(form, (member, fields) =>
    setMainContact(
      member,
      recordId.parse(fields.organizationId),
      optional.pipe(recordId.nullable()).parse(fields.contactId ?? ""),
    ),
  );
}
export async function archiveOpportunityAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member, fields) => archiveOpportunity(member, recordId.parse(fields.opportunityId)),
    (organizationId) => `/organizations/${organizationId}?tab=deals`,
  );
}
