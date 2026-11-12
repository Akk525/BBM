import { POST } from "@/app/api/tasks/route";
import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { getTask } from "@/lib/tasks/service";
import { saveTeam } from "@/lib/workspace/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
const auth = vi.hoisted(() => ({
  actor: null as { memberId: string; orgPermission: "administrator" | "member" } | null,
}));
vi.mock("@/lib/authz/guards", () => ({
  requireApiPrincipal: async () =>
    auth.actor
      ? { principal: auth.actor }
      : { response: Response.json({ code: "unauthorized" }, { status: 401 }) },
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
function request(body: unknown, origin = "https://bum.example.com") {
  return new Request("https://bum.example.com/api/tasks", {
    method: "POST",
    headers: { host: "bum.example.com", origin, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}
async function addMember(permission: "administrator" | "member") {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw new Error("fixture");
  await db
    .insert(member)
    .values({ personId: p.id, displayName: permission, orgPermission: permission });
  return p.id;
}
describe("task endpoint", () => {
  let admin: string;
  let ordinary: string;
  let teamId: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("administrator");
    ordinary = await addMember("member");
    teamId = await saveTeam(admin, { name: "Team", slug: "team", description: "" });
    await setTeamAccess(admin, ordinary, teamId, "member");
    auth.actor = { memberId: admin, orgPermission: "administrator" };
  });
  const data = (teamId: string) => ({
    teamId,
    projectId: "",
    meetingId: "",
    title: "API task",
    description: "Notes",
    assigneeId: "",
    priority: "medium",
    status: "todo",
    dueDate: "",
  });
  it("creates one canonical task and persists edits/status changes; rejects stale movement", async () => {
    const response = await POST(request({ action: "save", data: data(teamId) }));
    expect(response.status).toBe(200);
    const { task } = await response.json();
    expect(task).toMatchObject({ teamId, projectId: null, title: "API task" });
    expect(
      (
        await POST(
          request({
            action: "save",
            id: task.id,
            data: { ...data(teamId), title: "Edited", assigneeId: ordinary },
          }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await POST(
          request({ action: "status", id: task.id, status: "blocked", expectedStatus: "todo" }),
        )
      ).status,
    ).toBe(200);
    expect(
      (
        await POST(
          request({ action: "status", id: task.id, status: "done", expectedStatus: "todo" }),
        )
      ).status,
    ).toBe(409);
    expect(await getTask(ordinary, task.id)).toMatchObject({
      title: "Edited",
      status: "blocked",
      assigneeId: ordinary,
    });
  });
  it("enforces origin, authentication, validation and database authority rather than supplied capabilities", async () => {
    expect(
      (await POST(request({ action: "save", data: data(teamId) }, "https://evil.example"))).status,
    ).toBe(403);
    auth.actor = null;
    expect((await POST(request({ action: "save", data: data(teamId) }))).status).toBe(401);
    auth.actor = { memberId: ordinary, orgPermission: "administrator" }; // Spoofed cached capability never overrides the database role.
    expect((await POST(request({ action: "save", data: data(teamId) }))).status).toBe(403);
    auth.actor = { memberId: admin, orgPermission: "administrator" };
    const { teamId: _team, ...missingTeam } = data(teamId);
    expect((await POST(request({ action: "save", data: missingTeam }))).status).toBe(400);
    expect(
      (
        await POST(
          request({ action: "status", id: "invalid", status: "done", expectedStatus: "todo" }),
        )
      ).status,
    ).toBe(400);
    expect(
      (await POST(request({ action: "save", data: { ...data(teamId), assigneeId: admin } })))
        .status,
    ).toBe(400);
  });
});
