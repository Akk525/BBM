import { randomUUID } from "node:crypto";
import MeetingsPage from "@/app/meetings/page";
import { projectExecutionAction } from "@/app/project-execution-actions";
import { db } from "@/db/client";
import { activity, projectMilestoneTask } from "@/db/schema";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, expect, it, vi } from "vitest";
import { type World, world } from "./fixture";

const request = vi.hoisted(() => ({ memberId: "", origin: "https://workspace.example.com" }));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => ({ memberId: request.memberId }) }));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: request.memberId, orgPermission: "member" }),
}));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "workspace.example.com", origin: request.origin }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

let fixture: World;
beforeEach(async () => {
  fixture = await world();
  request.origin = "https://workspace.example.com";
});

it("rejects forged milestone submissions through the server action for a contributor and an administrator", async () => {
  const unknown = randomUUID();
  const submit = (taskId: string) => {
    const form = new FormData();
    for (const [key, value] of Object.entries({
      projectId: fixture.P,
      id: fixture.MS,
      operation: "link_task",
      taskId,
    }))
      form.set(key, value);
    return projectExecutionAction({}, form);
  };
  const before = await db.select().from(activity);
  request.memberId = fixture.pc;
  const denied = await submit(fixture.R);
  expect(denied.error).toMatch(/permission/);
  expect(await submit(unknown)).toEqual(denied);
  request.memberId = fixture.adm;
  const unavailable = await submit(fixture.R);
  expect(unavailable.error).toMatch(/unavailable/i);
  expect(await submit(unknown)).toEqual(unavailable);
  expect(await db.select().from(projectMilestoneTask)).toEqual([]);
  expect(await db.select().from(activity)).toEqual(before);
  // Positive control through the same action ensures the test reaches domain validation.
  expect(await submit(fixture.O)).toEqual({ success: true });
  expect(await db.select().from(projectMilestoneTask)).toMatchObject([{ taskId: fixture.O }]);
});

it("shows board filter controls only to board readers", async () => {
  const markup = async (view: string) =>
    renderToStaticMarkup(
      await MeetingsPage({
        searchParams: Promise.resolve({ view }),
      }),
    );
  request.memberId = fixture.pc;
  expect(await markup("meetings")).not.toMatch(/All meeting types|Board meetings<\/option>/);
  expect(await markup("actions")).not.toContain("All visibility");
  request.memberId = fixture.opm;
  expect(await markup("meetings")).toContain("All meeting types");
  expect(await markup("actions")).toContain("All visibility");
});
