"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import {
  ProjectRelationshipError,
  changeProjectOrganizationType,
  linkProjectOpportunity,
  linkProjectOrganization,
  unlinkProjectOpportunity,
  unlinkProjectOrganization,
} from "@/lib/workspace/project-crm";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { z } from "zod";
const command = z.discriminatedUnion("operation", [
  z.object({
    operation: z.literal("link_organization"),
    projectId: z.string().uuid(),
    organizationId: z.string().uuid(),
    relationshipType: z.enum(["partner", "sponsor", "host"]),
  }),
  z.object({
    operation: z.literal("change_type"),
    projectId: z.string().uuid(),
    organizationId: z.string().uuid(),
    relationshipType: z.enum(["partner", "sponsor", "host"]),
    nextType: z.enum(["partner", "sponsor", "host"]),
  }),
  z.object({
    operation: z.literal("unlink_organization"),
    projectId: z.string().uuid(),
    organizationId: z.string().uuid(),
    relationshipType: z.enum(["partner", "sponsor", "host"]),
  }),
  z.object({
    operation: z.literal("link_opportunity"),
    projectId: z.string().uuid(),
    opportunityId: z.string().uuid(),
  }),
  z.object({
    operation: z.literal("unlink_opportunity"),
    projectId: z.string().uuid(),
    opportunityId: z.string().uuid(),
  }),
]);
export async function projectRelationshipAction(
  _: FormResult,
  form: FormData,
): Promise<FormResult> {
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new WorkspaceAccessError();
    const input = command.parse(Object.fromEntries(form));
    const actor = session.memberId;
    switch (input.operation) {
      case "link_organization":
        await linkProjectOrganization(
          actor,
          input.projectId,
          input.organizationId,
          input.relationshipType,
        );
        break;
      case "change_type":
        await changeProjectOrganizationType(
          actor,
          input.projectId,
          input.organizationId,
          input.relationshipType,
          input.nextType,
        );
        break;
      case "unlink_organization":
        await unlinkProjectOrganization(
          actor,
          input.projectId,
          input.organizationId,
          input.relationshipType,
        );
        break;
      case "link_opportunity":
        await linkProjectOpportunity(actor, input.projectId, input.opportunityId);
        break;
      case "unlink_opportunity":
        await unlinkProjectOpportunity(actor, input.projectId, input.opportunityId);
        break;
    }
  } catch (error) {
    return {
      error:
        error instanceof ProjectRelationshipError
          ? error.message
          : error instanceof WorkspaceAccessError
            ? "You do not have permission to manage these relationships."
            : "Could not save this link. Check your access and values, then try again.",
    };
  }
  revalidatePath("/", "layout");
  return { success: true };
}
