"use server";
import type { FormResult } from "@/app/components/workspace-form";
import {
  AccessRequestError,
  approveAccessRequest,
  denyAccessRequest,
} from "@/lib/auth/access-request";
import { getSession } from "@/lib/auth/session";
import { setOrgPermission } from "@/lib/authz/org-permission";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { ProgressionRuleError } from "@/lib/progression/errors";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { ZodError, z } from "zod";

type Input = Record<string, string>;
const requestId = (input: Input) => z.string().uuid().parse(input.requestId);

/** Thin adapter: every rule and permission check lives in the services. */
const operations: Record<string, (actorId: string, input: Input) => Promise<unknown>> = {
  set_permission: setOrgPermission,
  approve_request: (actor, input) => approveAccessRequest(requestId(input), actor),
  deny_request: (actor, input) => denyAccessRequest(requestId(input), actor),
};

const REQUEST_ERRORS: Record<AccessRequestError["code"], string> = {
  forbidden: "You do not have permission to make this change.",
  not_found: "This request is no longer available.",
  not_pending: "This request has already been decided. Refresh the page.",
  already_member: "This wallet already belongs to a member.",
};

export async function adminAction(_: FormResult, form: FormData): Promise<FormResult> {
  let leavesAdmin = false;
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new WorkspaceAccessError();
    const input: Input = {};
    for (const [key, value] of form) if (typeof value === "string") input[key] = value;
    const run = operations[input.operation ?? ""];
    if (!run) throw new WorkspaceAccessError();
    await run(session.memberId, input);
    leavesAdmin =
      input.operation === "set_permission" &&
      input.memberId === session.memberId &&
      input.permission !== "administrator";
  } catch (error) {
    if (error instanceof ProgressionRuleError) return { error: error.message };
    if (error instanceof AccessRequestError) return { error: REQUEST_ERRORS[error.code] };
    if (error instanceof WorkspaceAccessError) return { error: REQUEST_ERRORS.forbidden };
    if (error instanceof ZodError) return { error: "Choose a valid option and try again." };
    return { error: "Could not save this change. Try again." };
  }
  // Permissions shape the sidebar and every page.
  revalidatePath("/", "layout");
  if (leavesAdmin) redirect("/");
  return { success: true };
}
