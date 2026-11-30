"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { MeetingReviewDateError } from "@/lib/meetings/review-integrity";
import { archiveDecision, archiveMeeting, saveDecision } from "@/lib/meetings/service";
import {
  WorkspaceAccessError,
  approveTask,
  archiveContent,
  archiveProject,
  archiveTask,
  saveDocument,
  saveEvent,
  saveMeeting,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setProjectTeam,
  setTaskStatus,
} from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
const value = (form: FormData, key: string) => {
  const raw = form.get(key);
  return typeof raw === "string" ? raw : "";
};
const id = (form: FormData, key = "id") => z.string().uuid().parse(value(form, key));
function data(form: FormData) {
  return Object.fromEntries(
    [...form.entries()].filter((entry): entry is [string, string] => typeof entry[1] === "string"),
  );
}
function instant(form: FormData, key: string) {
  const v = value(form, key);
  return v ? `${v}:00.000Z` : v;
}
async function perform(
  form: FormData,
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
          : error instanceof WorkspaceAccessError || error instanceof MeetingReviewDateError
            ? error.message
            : error instanceof Error &&
                [
                  "Assign ",
                  "Could not remove this vertical",
                  "Confirm the new task audience",
                  "Choose a participating ",
                  "Task changed.",
                ].some((prefix) => error.message.startsWith(prefix))
              ? error.message
              : "Could not save this record. Check your access and form values, then try again.",
    };
  }
  revalidatePath("/", "layout");
  if (destination) redirect(destination(typeof result === "string" ? result : ""));
  return { success: true };
}
export async function saveTeamAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member) => saveTeam(member, data(form), value(form, "id") || undefined),
    (record) => `/teams/${record}`,
  );
}
export async function saveProjectAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member) => saveProject(member, data(form), value(form, "id") || undefined),
    (record) => `/projects/${record}`,
  );
}
export async function saveTaskAction(_: FormResult, form: FormData) {
  return perform(form, (member) => saveTask(member, data(form), value(form, "id") || undefined));
}
export async function taskStatusAction(_: FormResult, form: FormData) {
  return perform(form, (member) => setTaskStatus(member, id(form), value(form, "status")));
}
export async function projectMemberAction(_: FormResult, form: FormData) {
  return perform(form, (member) =>
    setProjectMember(
      member,
      id(form, "projectId"),
      id(form, "memberId"),
      z.enum(["lead", "contributor", "viewer", "none"]).parse(value(form, "role")),
    ),
  );
}
export async function projectTeamAction(_: FormResult, form: FormData) {
  return perform(form, (actor) =>
    setProjectTeam(
      actor,
      id(form, "projectId"),
      id(form, "teamId"),
      z.enum(["add", "remove"]).parse(value(form, "operation")) === "add",
    ),
  );
}
export async function saveEventAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member) =>
      saveEvent(
        member,
        { ...data(form), startsAt: instant(form, "startsAt"), endsAt: instant(form, "endsAt") },
        value(form, "id") || undefined,
      ),
    (record) => `/calendar/${record}`,
  );
}
export async function saveMeetingAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member) =>
      saveMeeting(
        member,
        { ...data(form), heldAt: instant(form, "heldAt") },
        value(form, "id") || undefined,
      ),
    (record) => `/meetings/${record}`,
  );
}
export async function saveDocumentAction(_: FormResult, form: FormData) {
  return perform(
    form,
    (member) => saveDocument(member, data(form), value(form, "id") || undefined),
    (record) => `/documents/${record}`,
  );
}
export async function saveDecisionAction(_: FormResult, form: FormData) {
  return perform(form, (member) =>
    saveDecision(member, data(form), value(form, "id") || undefined),
  );
}
export async function archiveWorkspaceAction(_: FormResult, form: FormData) {
  const kind = value(form, "kind");
  return perform(
    form,
    async (member) => {
      const record = id(form);
      if (kind === "project") await archiveProject(member, record);
      else if (kind === "task") await archiveTask(member, record);
      else if (kind === "decision") await archiveDecision(member, record);
      else if (kind === "meeting") await archiveMeeting(member, record);
      else await archiveContent(member, z.enum(["event", "document"]).parse(kind), record);
    },
    () =>
      kind === "project"
        ? "/projects"
        : kind === "event"
          ? "/calendar"
          : kind === "meeting"
            ? "/meetings"
            : kind === "document"
              ? "/documents"
              : "/work",
  );
}

export async function approveTaskAction(_: FormResult, form: FormData) {
  return perform(form, (member) => approveTask(member, id(form)));
}
