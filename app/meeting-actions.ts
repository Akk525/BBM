"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { MeetingReviewDateError } from "@/lib/meetings/review-integrity";
import {
  MeetingRuleError,
  addMeetingNote,
  finishMeeting,
  publishBoardTask,
  saveBoardMeeting,
  setMeetingAttendance,
  setMeetingContext,
  setTaskReview,
} from "@/lib/meetings/service";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

/** Thin adapters: origin and session checks here; all authority lives in lib/meetings/service. */
function data(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}
function instant(form: FormData, key: string) {
  const raw = form.get(key);
  const v = typeof raw === "string" ? raw : "";
  return v ? `${v}:00.000Z` : v;
}
async function perform(
  write: (memberId: string) => Promise<unknown>,
  destination?: (id: string) => string,
): Promise<FormResult> {
  let result: unknown;
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new WorkspaceAccessError();
    result = await write(session.memberId);
  } catch (error) {
    return {
      error:
        error instanceof z.ZodError
          ? (error.issues[0]?.message ?? "Check the form values.")
          : error instanceof WorkspaceAccessError ||
              error instanceof MeetingRuleError ||
              error instanceof MeetingReviewDateError
            ? error.message
            : "Could not save this record. Check your access and form values, then try again.",
    };
  }
  revalidatePath("/", "layout");
  if (destination) redirect(destination(typeof result === "string" ? result : ""));
  return { success: true };
}
export async function saveBoardMeetingAction(_: FormResult, form: FormData) {
  const id = form.get("id");
  return perform(
    (member) =>
      saveBoardMeeting(
        member,
        { ...data(form), heldAt: instant(form, "heldAt") },
        typeof id === "string" && id ? id : undefined,
      ),
    (record) => `/meetings/${record}`,
  );
}
export async function meetingNoteAction(_: FormResult, form: FormData) {
  const { meetingId = "", note = "" } = data(form);
  return perform((member) => addMeetingNote(member, meetingId, note));
}
export async function finishMeetingAction(_: FormResult, form: FormData) {
  return perform((member) => finishMeeting(member, data(form).meetingId ?? ""));
}
export async function attendanceAction(_: FormResult, form: FormData) {
  return perform((member) => setMeetingAttendance(member, data(form)));
}
export async function meetingContextAction(_: FormResult, form: FormData) {
  return perform((member) => setMeetingContext(member, data(form)));
}
export async function taskReviewAction(_: FormResult, form: FormData) {
  return perform((member) => setTaskReview(member, data(form)));
}
export async function publishTaskAction(_: FormResult, form: FormData) {
  return perform((member) => publishBoardTask(member, data(form)));
}
