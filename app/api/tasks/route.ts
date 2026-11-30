import { requireApiPrincipal } from "@/lib/authz/guards";
import { withOriginCheck } from "@/lib/http/origin";
import { getTask } from "@/lib/tasks/service";
import {
  TaskConflictError,
  WorkspaceAccessError,
  archiveTask,
  saveTask,
  setTaskStatus,
} from "@/lib/workspace/service";
import { revalidatePath } from "next/cache";
import { z } from "zod";

const requestInput = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save"),
    id: z.string().uuid().optional(),
    data: z.object({ teamId: z.string().uuid() }).passthrough(),
  }),
  z.object({
    action: z.literal("status"),
    id: z.string().uuid(),
    status: z.string(),
    expectedStatus: z.string(),
  }),
  z.object({ action: z.literal("archive"), id: z.string().uuid() }),
]);
export const POST = withOriginCheck(async (request) => {
  const auth = await requireApiPrincipal();
  if ("response" in auth)
    return auth.response ?? Response.json({ code: "unauthorized" }, { status: 401 });
  try {
    const input = requestInput.parse(await request.json());
    let id: string;
    if (input.action === "save") id = await saveTask(auth.principal.memberId, input.data, input.id);
    else {
      id = input.id;
      if (input.action === "status")
        await setTaskStatus(auth.principal.memberId, id, input.status, input.expectedStatus);
      else await archiveTask(auth.principal.memberId, id);
    }
    revalidatePath("/", "layout");
    return Response.json(
      input.action === "archive"
        ? { id, archived: true }
        : { task: await getTask(auth.principal.memberId, id) },
    );
  } catch (error) {
    if (error instanceof z.ZodError || error instanceof SyntaxError)
      return Response.json({ error: "Check the task fields and try again." }, { status: 400 });
    if (error instanceof WorkspaceAccessError)
      return Response.json(
        { error: "This task is unavailable or your access has changed." },
        { status: 403 },
      );
    if (error instanceof TaskConflictError)
      return Response.json({ error: error.message }, { status: 409 });
    if (
      error instanceof Error &&
      (error.message.startsWith("Assign ") ||
        error.message.startsWith("Choose a participating") ||
        error.message.startsWith("Confirm the new task audience"))
    )
      return Response.json({ error: error.message }, { status: 400 });
    return Response.json({ error: "Could not save this task. Try again." }, { status: 500 });
  }
});
