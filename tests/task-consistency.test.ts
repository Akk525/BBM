import CalendarPage from "@/app/calendar/page";
import Home from "@/app/page";
import TeamPage from "@/app/teams/[teamId]/page";
import WorkPage from "@/app/work/page";
import { publishBoardTask } from "@/lib/meetings/service";
import { getTeamBoard, listAssignedTasks, listReadableTasks } from "@/lib/tasks/service";
import { taskHref } from "@/lib/workspace/presentation";
import { getProject, listTasks, saveTask } from "@/lib/workspace/service";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SENT, type World, preview, world } from "./acceptance/fixture";

const auth = vi.hoisted(() => ({ memberId: "" }));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: auth.memberId, orgPermission: "member" }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const TITLES = {
  project: "Synthetic project work",
  vertical: "Synthetic vertical-only work",
  restricted: "Synthetic restricted project work",
  restrictedVertical: "Synthetic restricted vertical work",
};

describe("assigned tasks are the same on every surface", () => {
  let w: World;
  const ids: Record<string, string> = {};
  beforeEach(async () => {
    w = await world();
    const dueDate = new Date().toISOString().slice(0, 10);
    const make = (title: string, assigneeId: string, projectId: string, meetingId = "") =>
      saveTask(w.adm, {
        ...w.base,
        dueDate,
        title,
        description: "",
        assigneeId,
        projectId,
        teamId: w.dev,
        meetingId,
      });
    // opmPc is an Operations member (board reader), Development member and project contributor.
    ids.project = await make(TITLES.project, w.opmPc, w.P);
    ids.vertical = await make(TITLES.vertical, w.opmPc, "");
    ids.restricted = await make(TITLES.restricted, w.opmPc, w.P, w.M1);
    ids.restrictedVertical = await make(TITLES.restrictedVertical, w.opmPc, "", w.M1);
  }, 30000);

  async function pages(memberId: string) {
    auth.memberId = memberId;
    const searchParams = Promise.resolve({});
    const [home, work, calendar] = [
      renderToStaticMarkup(await Home()),
      renderToStaticMarkup(await WorkPage({ searchParams })),
      renderToStaticMarkup(await CalendarPage({ searchParams })),
    ];
    return { home, work, calendar };
  }

  it("shows project, vertical-only and authorized restricted work on Home, My Work and Calendar", async () => {
    const html = await pages(w.opmPc);
    for (const [surface, markup] of Object.entries(html))
      for (const title of Object.values(TITLES)) expect(markup, surface).toContain(title);
    // A vertical-only task links to its vertical board, never to /projects/null.
    expect(html.home).toContain(`/teams/${w.dev}?tab=board&amp;task=${ids.vertical}`);
    expect(html.calendar).toContain(`/teams/${w.dev}?tab=board&amp;task=${ids.vertical}`);
    expect(html.home + html.calendar + html.work).not.toContain("/projects/null");
    expect(html.home).not.toContain("null ·");
  });

  /** Opens the exact address a surface links to, as the browser would. */
  async function follow(memberId: string, taskId: string) {
    auth.memberId = memberId;
    const [task] = (await listReadableTasks(w.adm)).filter((row) => row.id === taskId);
    if (!task) throw new Error("missing task");
    const url = new URL(taskHref(task), "https://bum.example.com");
    return renderToStaticMarkup(
      await TeamPage({
        params: Promise.resolve({ teamId: url.pathname.split("/")[2] ?? "" }),
        searchParams: Promise.resolve(Object.fromEntries(url.searchParams)),
      }),
    );
  }

  it("opens the board that holds the task a vertical-only link names", async () => {
    for (const actor of [w.opmPc, w.vm, w.ldr])
      expect(await follow(actor, ids.vertical ?? "")).toContain(TITLES.vertical);
    expect(await follow(w.opmPc, ids.restrictedVertical ?? "")).toContain(
      TITLES.restrictedVertical,
    );
    // The link is an address, not a grant.
    expect(await follow(w.vm, ids.restrictedVertical ?? "")).not.toContain(
      TITLES.restrictedVertical,
    );
    await expect(follow(w.out, ids.vertical ?? "")).rejects.toThrow();
    // Project tasks keep their project address.
    const [project] = (await listReadableTasks(w.adm)).filter((row) => row.id === ids.project);
    expect(project && taskHref(project)).toBe(`/projects/${w.P}#task-${ids.project}`);
  });

  it("keeps restricted work and its source meeting away from everyone without board access", async () => {
    for (const actor of [w.pc, w.vm, w.att, w.out, w.pv]) {
      const html = Object.values(await pages(actor)).join("");
      for (const secret of [
        TITLES.restricted,
        TITLES.restrictedVertical,
        SENT.meeting,
        SENT.task,
        w.M1,
      ])
        expect(html).not.toContain(secret);
    }
  });

  it("agrees across the canonical list, My Work, vertical boards and project tasks for every role", async () => {
    const sorted = (rows: { id: string }[]) => rows.map((row) => row.id).sort();
    for (const actor of [w.adm, w.ldr, w.opmPc, w.pl, w.pc, w.pv]) {
      const readable = await listReadableTasks(actor);
      expect(sorted(await listAssignedTasks(actor))).toEqual(
        sorted(readable.filter((task) => task.assigneeId === actor)),
      );
      expect(sorted((await getProject(actor, w.P)).tasks)).toEqual(
        sorted(readable.filter((task) => task.projectId === w.P)),
      );
      expect(sorted(await listTasks(actor))).toEqual(
        sorted(readable.filter((task) => task.projectId)),
      );
    }
    for (const actor of [w.adm, w.ldr, w.opmPc, w.pl, w.pc, w.vm])
      expect(sorted((await getTeamBoard(actor, w.dev)).tasks)).toEqual(
        sorted((await listReadableTasks(actor)).filter((task) => task.teamId === w.dev)),
      );
  });

  it("publishes the same vertical-only row to its vertical without exposing the meeting", async () => {
    expect((await getTeamBoard(w.vm, w.dev)).tasks.map((task) => task.id)).not.toContain(
      ids.restrictedVertical,
    );
    await publishBoardTask(w.adm, await preview(ids.restrictedVertical ?? ""));
    const seen = (await getTeamBoard(w.vm, w.dev)).tasks.find(
      (task) => task.id === ids.restrictedVertical,
    );
    expect(seen).toMatchObject({ title: SENT.published, meetingId: null, boardVisibility: null });
    expect((await pages(w.opmPc)).home).toContain(SENT.published);
    expect((await pages(w.vm)).calendar).toContain(SENT.published);
  });
});
