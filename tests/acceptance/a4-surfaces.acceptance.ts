// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: sentinel sweep over every rendered surface, service projection and the task API,
// per persona, before publication, after publication, after archival and after access revocation.
import { POST } from "@/app/api/tasks/route";
import CalendarPage from "@/app/calendar/page";
import MeetingPage from "@/app/meetings/[meetingId]/page";
import MeetingsPage from "@/app/meetings/page";
import Home from "@/app/page";
import ProjectPage from "@/app/projects/[projectId]/page";
import TeamPage from "@/app/teams/[teamId]/page";
import WorkPage from "@/app/work/page";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  getMeetingWorkspace,
  listDecisions,
  listMeetingDirectory,
  publishBoardTask,
  setTaskReview,
} from "@/lib/meetings/service";
import { getTeamBoard, listAssignedTasks, listReadableTasks } from "@/lib/tasks/service";
import { getProjectExecution } from "@/lib/workspace/project-execution";
import { archiveTask, getProject, listTasks } from "@/lib/workspace/service";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { SENT, type World, preview, world } from "./fixture";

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
  redirect: () => {
    throw new Error("REDIRECT");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/",
}));

const report: Record<string, unknown> = {};
let w: World;
beforeEach(async () => {
  w = await world();
}, 30000);

async function safe(label: string, run: () => Promise<unknown>) {
  try {
    const value = await run();
    return `${label}:${typeof value === "string" ? value : JSON.stringify(value)}`;
  } catch (error) {
    return `${label}:<${(error as Error).message.slice(0, 40)}>`;
  }
}
const html = (node: Promise<unknown>) =>
  node.then((n) => renderToStaticMarkup(n as React.ReactElement));

async function sweep(actor: string) {
  auth.memberId = actor;
  const parts = await Promise.all([
    safe("meetings", () => html(MeetingsPage({ searchParams: Promise.resolve({}) }))),
    safe("decisions", () =>
      html(MeetingsPage({ searchParams: Promise.resolve({ view: "decisions" }) })),
    ),
    safe("actions", () =>
      html(MeetingsPage({ searchParams: Promise.resolve({ view: "actions" }) })),
    ),
    safe("meetingM1", () => html(MeetingPage({ params: Promise.resolve({ meetingId: w.M1 }) }))),
    safe("meetingM2", () => html(MeetingPage({ params: Promise.resolve({ meetingId: w.M2 }) }))),
    safe("work", () => html(WorkPage({ searchParams: Promise.resolve({}) }))),
    safe("home", () => html(Home())),
    safe("calendar", () =>
      html(CalendarPage({ searchParams: Promise.resolve({ view: "agenda" }) })),
    ),
    safe("calendarMonth", () => html(CalendarPage({ searchParams: Promise.resolve({}) }))),
    safe("project", () => html(ProjectPage({ params: Promise.resolve({ projectId: w.P }) }))),
    safe("teamDev", () =>
      html(
        TeamPage({
          params: Promise.resolve({ teamId: w.dev }),
          searchParams: Promise.resolve({ tab: "board" }),
        }),
      ),
    ),
    safe("teamDevTask", () =>
      html(
        TeamPage({
          params: Promise.resolve({ teamId: w.dev }),
          searchParams: Promise.resolve({ tab: "board", task: w.RV }),
        }),
      ),
    ),
    safe("svc.listTasks", () => listTasks(actor)),
    safe("svc.assigned", () => listAssignedTasks(actor)),
    safe("svc.readable", () => listReadableTasks(actor)),
    safe("svc.project", () => getProject(actor, w.P)),
    safe("svc.execution", () => getProjectExecution(actor, w.P)),
    safe("svc.board", () => getTeamBoard(actor, w.dev)),
    safe("svc.directory", () => listMeetingDirectory(actor)),
    safe("svc.decisions", () => listDecisions(actor)),
    safe("svc.workspaceM1", () => getMeetingWorkspace(actor, w.M1)),
    safe("api.R", async () => {
      const r = await POST(
        new Request("https://acc.example.com/api/tasks", {
          method: "POST",
          headers: {
            host: "acc.example.com",
            origin: "https://acc.example.com",
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            action: "status",
            id: w.R,
            status: "todo",
            expectedStatus: "todo",
          }),
        }),
      );
      return `${r.status}:${JSON.stringify(await r.json())}`;
    }),
  ]);
  return parts;
}

/** Board-confidential tokens that a non-board persona must never receive. */
const boardTokens = (w: World) => [
  SENT.meeting,
  SENT.agenda,
  SENT.notes,
  SENT.minutes,
  SENT.decision,
  SENT.rationale,
  w.M1,
  w.M2,
  w.D1,
  "Restricted",
  "Published",
  "Board · Restricted",
];
const restrictedTaskTokens = (w: World) => [SENT.task, SENT.taskDesc, SENT.vtask, w.R, w.RV];

function leaks(parts: string[], tokens: string[]) {
  const found: string[] = [];
  for (const part of parts) {
    const label = part.slice(0, part.indexOf(":"));
    for (const t of tokens) if (part.includes(t)) found.push(`${label} -> ${t}`);
  }
  return found;
}

const nonBoard = ["pl", "pc", "pv", "vm", "att", "out"] as const;

describe("A14 sentinel sweep across surfaces", () => {
  it("before publication: no board or restricted tokens for non-board personas; OPL/OPM see no project-P tasks", async () => {
    const result: Record<string, string[]> = {};
    for (const p of nonBoard) {
      const parts = await sweep(w[p]);
      result[p] = leaks(parts, [...boardTokens(w), ...restrictedTaskTokens(w)]);
    }
    for (const p of ["opl", "opm"] as const) {
      const parts = await sweep(w[p]);
      result[p] = leaks(parts, [SENT.task, SENT.taskDesc, w.R, SENT.hiddenProject, w.Q]);
    }
    report.beforePublication = result;
    for (const [p, found] of Object.entries(result)) expect({ p, found }).toEqual({ p, found: [] });
    // Positive control: board readers do see the board content.
    const ldr = (await sweep(w.ldr)).join("\n");
    expect(ldr).toContain(SENT.meeting);
    expect(ldr).toContain(SENT.task);
  }, 120000);

  it("after publication, linking and review: published task visible to its audience without provenance", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    const { executeProjectCommand } = await import("@/lib/workspace/project-execution");
    await executeProjectCommand(w.pl, {
      projectId: w.P,
      operation: "link_task",
      id: w.MS,
      taskId: w.R,
    });
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "add" });
    const result: Record<string, string[]> = {};
    for (const p of nonBoard) {
      const parts = await sweep(w[p]);
      result[p] = leaks(parts, [...boardTokens(w), SENT.task, SENT.taskDesc, SENT.vtask, w.RV]);
    }
    report.afterPublication = result;
    for (const [p, found] of Object.entries(result)) expect({ p, found }).toEqual({ p, found: [] });
    const pc = (await sweep(w.pc)).join("\n");
    expect(pc).toContain(SENT.published);
    expect(pc).toContain(w.R);
    expect((await sweep(w.vm)).join("\n")).not.toContain(SENT.published); // vm lacks project P access
  }, 120000);

  it("after archival and after revocation: archived tasks vanish; revoked board readers lose board content", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "add" });
    await archiveTask(w.adm, w.R);
    const archived: Record<string, string[]> = {};
    for (const p of nonBoard)
      archived[p] = leaks(await sweep(w[p]), [
        ...boardTokens(w),
        SENT.published,
        w.R,
        SENT.vtask,
        w.RV,
      ]);
    report.afterArchival = archived;
    for (const [p, found] of Object.entries(archived))
      expect({ p, found }).toEqual({ p, found: [] });

    // Revocation: opm loses board read entirely; opl demoted keeps read.
    await setTeamAccess(w.adm, w.opm, w.ops, null);
    await setTeamAccess(w.adm, w.opl, w.ops, "member");
    const revoked = leaks(await sweep(w.opm), boardTokens(w));
    const demoted = (await sweep(w.opl)).join("\n");
    report.afterRevocation = {
      opmRemoved: revoked,
      oplDemotedSeesMeeting: demoted.includes(SENT.meeting),
    };
    expect(revoked).toEqual([]);
    expect(demoted).toContain(SENT.meeting);
    if (process.env.ACC_VERBOSE === "1") console.log(JSON.stringify(report));
  }, 120000);
});
