"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { archiveMember } from "@/lib/progression/archival";
import { ProgressionRuleError } from "@/lib/progression/errors";
import {
  correctPeriod,
  deletePeriodInError,
  recordMembershipPeriod,
  recordRolePeriod,
} from "@/lib/progression/history";
import {
  correctLifecycleTransition,
  deleteLifecycleTransitionInError,
  recordLifecycleTransition,
  setMemberProfile,
} from "@/lib/progression/lifecycle";
import {
  archivePosition,
  correctAppointment,
  createPosition,
  deleteAppointmentInError,
  recordAppointment,
  updatePosition,
} from "@/lib/progression/positions";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { ZodError } from "zod";

type Input = Record<string, string>;
const id = (input: Input) => input.id ?? "";

/** Thin adapter: every rule and permission check lives in lib/progression. */
const operations: Record<string, (actorId: string, input: Input) => Promise<unknown>> = {
  record_period: recordMembershipPeriod,
  record_role: recordRolePeriod,
  correct_period: correctPeriod,
  delete_period: deletePeriodInError,
  create_position: createPosition,
  update_position: updatePosition,
  archive_position: (actor, input) => archivePosition(actor, id(input)),
  record_appointment: recordAppointment,
  correct_appointment: correctAppointment,
  delete_appointment: (actor, input) => deleteAppointmentInError(actor, id(input)),
  record_lifecycle: recordLifecycleTransition,
  correct_lifecycle: correctLifecycleTransition,
  delete_lifecycle: (actor, input) => deleteLifecycleTransitionInError(actor, id(input)),
  set_profile: setMemberProfile,
  archive_member: (actor, input) => archiveMember(actor, input.memberId ?? ""),
};

export async function progressionAction(_: FormResult, form: FormData): Promise<FormResult> {
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new WorkspaceAccessError();
    const input: Input = {};
    for (const [key, value] of form) if (typeof value === "string") input[key] = value;
    const run = operations[input.operation ?? ""];
    if (!run) throw new WorkspaceAccessError();
    await run(session.memberId, input);
  } catch (error) {
    if (error instanceof ProgressionRuleError) return { error: error.message };
    if (error instanceof WorkspaceAccessError)
      return { error: "You do not have permission to change this record." };
    if (error instanceof ZodError) return { error: "Check the required fields and dates." };
    return { error: "Could not save this record. Try again." };
  }
  revalidatePath("/members", "layout");
  revalidatePath("/admin", "layout");
  return { success: true };
}
