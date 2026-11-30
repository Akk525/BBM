import { POST } from "@/app/api/tasks/route";
import CalendarPage from "@/app/calendar/page";
import MeetingPage from "@/app/meetings/[meetingId]/page";
import MeetingsPage from "@/app/meetings/page";
import Home from "@/app/page";
import ProjectPage from "@/app/projects/[projectId]/page";
import WorkPage from "@/app/work/page";
import { db } from "@/db/client";
import { projectTask } from "@/db/schema";
import { member, person } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  publishBoardTask as publishBoundBoardTask,
  saveBoardMeeting,
  saveDecision as saveDecisionWithRationale,
  setMeetingAttendance,
} from "@/lib/meetings/service";
import { saveProject, saveTask, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ memberId: "" }));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: auth.memberId, orgPermission: "member" }),
  requireApiPrincipal: async () => ({
    principal: { memberId: auth.memberId, orgPermission: "member" },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

async function addMember(name: string, permission: "leadership" | "member" | "administrator") {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw Error("fixture");
  await db.insert(member).values({ personId: p.id, displayName: name, orgPermission: permission });
  return p.id;
}
const render = async (node: Promise<React.ReactElement>) => renderToStaticMarkup(await node);
const apiRequest = (body: unknown) =>
  new Request("https://bum.example.com/api/tasks", {
    method: "POST",
    headers: {
      host: "bum.example.com",
      origin: "https://bum.example.com",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(body),
  });

async function publishBoardTask(
  actorId: string,
  input: { taskId: string; title: string; description: string; confirm?: string },
) {
  const [task] = await db.select().from(projectTask).where(eq(projectTask.id, input.taskId));
  if (!task) throw new Error("Missing publication fixture.");
  return publishBoundBoardTask(actorId, {
    ...input,
    expectedUpdatedAt: task.updatedAt.toISOString(),
    projectId: task.projectId ?? "",
    teamId: task.teamId,
    assigneeId: task.assigneeId ?? "",
  });
}

function saveDecision(actorId: string, input: Record<string, unknown>, id?: string) {
  return saveDecisionWithRationale(
    actorId,
    { rationale: "Record the reason for this decision.", ...input },
    id,
  );
}

describe("Slice 04 confidentiality across rendered surfaces and the task API", () => {
  let chair: string;
  let contributor: string;
  let development: string;
  let projectId: string;
  let meetingId: string;
  let taskId: string;
  beforeEach(async () => {
    await resetDb();
    const admin = await addMember("Synthetic admin", "administrator");
    chair = await addMember("Synthetic chair", "leadership");
    contributor = await addMember("Synthetic contributor", "member");
    development = await saveTeam(admin, {
      name: "Development",
      slug: "development",
      description: "",
    });
    await setTeamAccess(admin, contributor, development, "lead");
    projectId = await saveProject(admin, {
      name: "Synthetic project",
      description: "",
      teamId: development,
      type: "development",
      status: "active",
      dueDate: "",
    });
    await setProjectMember(admin, projectId, contributor, "contributor");
    meetingId = await saveBoardMeeting(chair, {
      title: "Synthetic Board Secret Meeting",
      heldAt: new Date().toISOString(),
      agenda: "Synthetic secret agenda",
      notes: "Synthetic secret notes",
      status: "held",
      minutesUrl: "https://docs.example.com/synthetic-minutes",
      minutesSectionUrl: "",
    });
    await saveDecision(chair, { meetingId, title: "Synthetic secret decision" });
    await setMeetingAttendance(chair, { meetingId, memberId: contributor, status: "present" });
    taskId = await saveTask(chair, {
      meetingId,
      teamId: development,
      projectId,
      assigneeId: "",
      title: "Synthetic restricted action",
      description: "Synthetic restricted context",
      status: "todo",
      priority: "high",
      dueDate: new Date().toISOString().slice(0, 10),
    });
  });

  it("renders the board meeting for board members and 404s for an attending ordinary member", async () => {
    auth.memberId = chair;
    const page = await render(MeetingPage({ params: Promise.resolve({ meetingId }) }));
    expect(page).toContain("Synthetic Board Secret Meeting");
    expect(page).toContain("Synthetic restricted action");
    expect(page).toContain("Restricted");
    expect(page).toContain("Publish");
    expect(page).toContain("https://docs.example.com/synthetic-minutes");
    auth.memberId = contributor;
    await expect(render(MeetingPage({ params: Promise.resolve({ meetingId }) }))).rejects.toThrow(
      "NOT_FOUND",
    );
  });

  it("exposes no restricted names, counts or provenance on ordinary surfaces before or after publication", async () => {
    auth.memberId = contributor;
    const surfaces = async () =>
      [
        await render(MeetingsPage({ searchParams: Promise.resolve({}) })),
        await render(MeetingsPage({ searchParams: Promise.resolve({ view: "decisions" }) })),
        await render(MeetingsPage({ searchParams: Promise.resolve({ view: "actions" }) })),
        await render(WorkPage({ searchParams: Promise.resolve({}) })),
        await render(Home()),
        await render(CalendarPage({ searchParams: Promise.resolve({ view: "agenda" }) })),
        await render(ProjectPage({ params: Promise.resolve({ projectId }) })),
      ].join("\n");
    const before = await surfaces();
    expect(before).not.toMatch(
      /Synthetic Board Secret|secret decision|restricted action|secret agenda/,
    );
    expect(before).not.toContain(meetingId);
    const restricted = await POST(
      apiRequest({ action: "status", id: taskId, status: "done", expectedStatus: "todo" }),
    );
    expect(restricted.status).toBe(403);
    expect(JSON.stringify(await restricted.json())).not.toContain("Synthetic");

    await publishBoardTask(chair, {
      taskId,
      title: "Synthetic published action",
      description: "Synthetic public description",
      confirm: "on",
    });
    await saveTask(
      chair,
      {
        meetingId: "",
        teamId: development,
        projectId,
        assigneeId: contributor,
        title: "Synthetic published action",
        description: "Synthetic public description",
        status: "todo",
        priority: "high",
        dueDate: new Date().toISOString().slice(0, 10),
      },
      taskId,
    );
    const after = await surfaces();
    expect(after).toContain("Synthetic published action");
    expect(after).not.toMatch(/Synthetic Board Secret|secret decision|secret agenda|Published/);
    expect(after).not.toContain(meetingId);
    const response = await POST(
      apiRequest({ action: "status", id: taskId, status: "in_progress", expectedStatus: "todo" }),
    );
    expect(response.status).toBe(200);
    const { task } = await response.json();
    expect(task).toMatchObject({
      id: taskId,
      status: "in_progress",
      meetingId: null,
      boardVisibility: null,
      publishedBy: null,
    });
  });
});
