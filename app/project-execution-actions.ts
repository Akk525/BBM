"use server";
import type { FormResult } from "@/app/components/workspace-form";
import { getSession } from "@/lib/auth/session";
import { assertSameOriginHeaders } from "@/lib/http/origin";
import { ProjectExecutionError, executeProjectCommand } from "@/lib/workspace/project-execution";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { ZodError } from "zod";

export async function projectExecutionAction(_: FormResult, form: FormData): Promise<FormResult> {
  try {
    assertSameOriginHeaders(await headers());
    const session = await getSession();
    if (!session) throw new WorkspaceAccessError();
    await executeProjectCommand(session.memberId, Object.fromEntries(form));
  } catch (error) {
    if (error instanceof ProjectExecutionError) return { error: error.message };
    if (error instanceof WorkspaceAccessError)
      return { error: "You do not have permission to change this project record." };
    if (error instanceof ZodError) {
      const issue = error.issues[0];
      if (issue?.code === "custom") return { error: issue.message };
      return { error: "Check the required fields, dates, and evidence URL." };
    }
    return { error: "Could not save the project record. Try again." };
  }
  revalidatePath("/projects/[projectId]", "page");
  return { success: true };
}
