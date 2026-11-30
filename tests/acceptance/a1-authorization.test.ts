// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent acceptance: capability matrix, Operations boundaries, publication/creation authority,
// hidden-vs-nonexistent identifiers, restricted milestone links, hidden-relationship preservation.
import { randomUUID } from "node:crypto";
import { POST } from "@/app/api/tasks/route";
import { db } from "@/db/client";
import {
  activity,
  projectMilestoneTask,
  projectTask,
  teamMembership,
  workspaceDecision,
  workspaceMeetingProject,
} from "@/db/schema";
import { isBoardReader } from "@/lib/authz/board";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  archiveMeeting,
  canCreateBoardMeeting,
  getMeetingWorkspace,
  listDecisions,
  publishBoardTask,
  saveBoardMeeting,
  saveDecision,
  setMeetingAttendance,
  setMeetingContext,
  setTaskReview,
} from "@/lib/meetings/service";
import { getTask, listAssignedTasks } from "@/lib/tasks/service";
import { executeProjectCommand } from "@/lib/workspace/project-execution";
import { archiveTask, saveTask, setTaskStatus } from "@/lib/workspace/service";
import { and, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DATES,
  SENT,
  type World,
  activityCount,
  failure,
  preview,
  rawPool,
  task,
  world,
} from "./fixture";

const auth = vi.hoisted(() => ({ memberId: "" }));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: auth.memberId, orgPermission: "member" }),
  requireApiPrincipal: async () => ({
    principal: { memberId: auth.memberId, orgPermission: "member" },
  }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const api = (body: unknown) =>
  POST(
    new Request("https://acc.example.com/api/tasks", {
      method: "POST",
      headers: {
        host: "acc.example.com",
        origin: "https://acc.example.com",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    }),
  );

let w: World;
beforeEach(async () => {
  w = await world();
}, 30000);

describe("A1 board capability matrix (read vs manage) for every persona", () => {
  it("separates board read, board management and vertical-meeting authority", async () => {
    const expected: Record<string, { read: boolean; manage: boolean }> = {
      adm: { read: true, manage: true },
      ldr: { read: true, manage: true },
      opl: { read: true, manage: true },
      oplPl: { read: true, manage: true },
      opm: { read: true, manage: false },
      opmPc: { read: true, manage: false },
      pl: { read: false, manage: false },
      pc: { read: false, manage: false },
      pv: { read: false, manage: false },
      vm: { read: false, manage: false },
      att: { read: false, manage: false },
      out: { read: false, manage: false },
    };
    const observed: Record<string, { read: boolean; manage: boolean; writes: string[] }> = {};
    for (const [name, exp] of Object.entries(expected)) {
      const actor = w[name as keyof World] as string;
      let read = false;
      let canManage = false;
      try {
        const ws = await getMeetingWorkspace(actor, w.M1);
        read = true;
        canManage = ws.canManage;
      } catch {}
      // Fresh meeting per persona so archival does not interfere.
      const target = await saveBoardMeeting(w.ldr, w.board(`Acc matrix ${name}`, DATES.m1));
      const writes: string[] = [];
      const attempt = async (label: string, command: Promise<unknown>) => {
        try {
          await command;
          writes.push(label);
        } catch {}
      };
      await attempt(
        "edit",
        saveBoardMeeting(actor, w.board(`Acc edited ${name}`, DATES.m1), target),
      );
      await attempt(
        "attendance",
        setMeetingAttendance(actor, { meetingId: target, memberId: w.vm, status: "absent" }),
      );
      await attempt(
        "decision",
        saveDecision(actor, { meetingId: target, title: "Acc d", rationale: "because" }),
      );
      await attempt(
        "context",
        setMeetingContext(actor, {
          meetingId: target,
          kind: "team",
          targetId: w.ops,
          operation: "add",
        }),
      );
      await attempt("archive", archiveMeeting(actor, target));
      observed[name] = { read, manage: canManage, writes };
      expect({ name, read, manage: canManage }).toEqual({ name, ...exp });
      expect({ name, writes }).toEqual({
        name,
        writes: exp.manage ? ["edit", "attendance", "decision", "context", "archive"] : [],
      });
      expect(await canCreateBoardMeeting(actor)).toBe(exp.manage);
    }
    // Vertical meetings gain no Operations bonus.
    for (const actor of [w.opl, w.opm]) {
      expect(await failure(saveBoardMeeting(actor, w.board("x", DATES.m1), w.VMT))).toMatchObject({
        name: "WorkspaceAccessError",
      });
    }
  }, 60000);
});

describe("A2 board task creation and publication authority", () => {
  const create = (actor: string, w: World, projectId: string) =>
    saveTask(actor, {
      ...w.base,
      meetingId: w.M1,
      teamId: w.dev,
      projectId,
      title: "Acc created",
      description: "",
    });

  it("keeps creation to admin/leadership with existing task authority", async () => {
    for (const actor of [w.opl, w.oplPl, w.opm, w.opmPc, w.pl, w.pc]) {
      expect(await failure(create(actor, w, w.P))).toMatchObject({ name: "WorkspaceAccessError" });
    }
    expect(await create(w.ldr, w, w.P)).toMatch(/[0-9a-f-]{36}/);
    // Leadership without vertical lead cannot create a vertical-only board item (unchanged rule).
    expect(await failure(create(w.ldr, w, ""))).toMatchObject({ name: "WorkspaceAccessError" });
    expect(await create(w.adm, w, "")).toMatch(/[0-9a-f-]{36}/);
  }, 30000);

  it("denies publication to Operations leads (even as project lead) and every non-publisher identically", async () => {
    const before = await task(w.R);
    const errors = [];
    for (const actor of [w.opl, w.oplPl, w.opm, w.opmPc, w.pl, w.pc, w.pv, w.out]) {
      errors.push(await failure(publishBoardTask(actor, await preview(w.R))));
    }
    expect(new Set(errors.map((e) => `${e.name}:${e.message}`)).size).toBe(1);
    expect(errors[0]?.name).toBe("WorkspaceAccessError");
    expect(await task(w.R)).toEqual(before);
    // Leadership without vertical-lead authority cannot publish a vertical-only item.
    expect(await failure(publishBoardTask(w.ldr, await preview(w.RV)))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    await publishBoardTask(w.ldr, await preview(w.R));
    expect(await task(w.R)).toMatchObject({
      id: w.R,
      boardVisibility: "published",
      publishedBy: w.ldr,
    });
    await publishBoardTask(w.adm, await preview(w.RV));
  }, 30000);
});

describe("A3 hidden versus nonexistent identifiers", () => {
  it("returns indistinguishable errors and writes nothing across read and mutation paths", async () => {
    const archived = await saveTask(w.adm, {
      ...w.base,
      meetingId: "",
      teamId: w.dev,
      projectId: w.P,
      title: "Acc archived",
      description: "",
    });
    await archiveTask(w.adm, archived);
    const qTask = await saveTask(w.adm, {
      ...w.base,
      meetingId: "",
      teamId: w.res,
      projectId: w.Q,
      title: "Acc Q task",
      description: "",
    });
    const ids = { restricted: w.R, nonexistent: randomUUID(), archived, otherProject: qTask };
    const before = await activityCount();
    const probe = async (label: string, run: (id: string) => Promise<unknown>) => {
      const results: Record<string, string> = {};
      for (const [kind, id] of Object.entries(ids)) {
        const e = await failure(run(id));
        results[kind] = `${e.name}:${e.message}`;
      }
      expect({ label, distinct: new Set(Object.values(results)).size, results }).toMatchObject({
        label,
        distinct: 1,
      });
    };
    // Contributor on P who is not a board reader.
    await probe("getTask", (id) => getTask(w.pc, id));
    await probe("setTaskStatus", (id) => setTaskStatus(w.pc, id, "done", "todo"));
    await probe("archiveTask", (id) => archiveTask(w.pc, id));
    await probe("saveTask", (id) =>
      saveTask(
        w.pc,
        { ...w.base, meetingId: "", teamId: w.dev, projectId: w.P, title: "x", description: "" },
        id,
      ),
    );
    await probe("publishBoardTask", async (id) =>
      publishBoardTask(w.pc, {
        taskId: id,
        teamId: w.dev,
        projectId: w.P,
        assigneeId: "",
        expectedUpdatedAt: new Date().toISOString(),
        title: "x",
        description: "",
        confirm: "on",
      }),
    );
    // Project lead (milestone manager) who is not a board reader.
    await probe("link_task", (id) =>
      executeProjectCommand(w.pl, { projectId: w.P, operation: "link_task", id: w.MS, taskId: id }),
    );
    // Operations lead: board manager who cannot read project P (so R is hidden from them).
    await probe("setTaskReview", (id) =>
      setTaskReview(w.opl, { meetingId: w.M2, taskId: id, operation: "add" }),
    );
    expect(await activityCount()).toBe(before);

    // API: identical status and body for hidden and nonexistent.
    auth.memberId = w.pc;
    const bodies = [];
    for (const id of Object.values(ids)) {
      const response = await api({ action: "status", id, status: "done", expectedStatus: "todo" });
      bodies.push(`${response.status}:${JSON.stringify(await response.json())}`);
    }
    expect(new Set(bodies).size).toBe(1);
    expect(bodies[0]).not.toMatch(/ACCSENT|restricted|board/i);
  }, 60000);

  it("authorizes before state-specific publication or review feedback", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    // Already-published: non-publishers with task authority see access denial, not the state message.
    const e = await failure(publishBoardTask(w.oplPl, await preview(w.R)));
    expect(e.name).toBe("WorkspaceAccessError");
    // Origin-meeting review: non-managers see access denial, not "originated in this meeting".
    const r = await failure(
      setTaskReview(w.opm, { meetingId: w.M1, taskId: w.R, operation: "add" }),
    );
    expect(r.name).toBe("WorkspaceAccessError");
  }, 30000);
});

describe("A4 restricted milestone associations", () => {
  it("rejects every role, every path, and raw SQL; links the same UUID after publication", async () => {
    const msg = (
      await failure(
        executeProjectCommand(w.pl, {
          projectId: w.P,
          operation: "link_task",
          id: w.MS,
          taskId: randomUUID(),
        }),
      )
    ).message;
    // Milestone managers (admin, explicit project leads) get the generic unavailable message.
    for (const [name, actor] of Object.entries({ adm: w.adm, pl: w.pl, oplPl: w.oplPl })) {
      const e = await failure(
        executeProjectCommand(actor, {
          projectId: w.P,
          operation: "link_task",
          id: w.MS,
          taskId: w.R,
        }),
      );
      expect({ name, message: e.message }).toEqual({ name, message: msg });
    }
    // Leadership without a project grant is not a milestone manager at all (Slice 03 rule).
    expect(
      (
        await failure(
          executeProjectCommand(w.ldr, {
            projectId: w.P,
            operation: "link_task",
            id: w.MS,
            taskId: w.R,
          }),
        )
      ).name,
    ).toBe("WorkspaceAccessError");
    const pool = rawPool();
    try {
      const insert = await pool
        .query(
          "insert into project_milestone_task(project_id,milestone_id,task_id,created_by) values ($1,$2,$3,$4)",
          [w.P, w.MS, w.R, w.adm],
        )
        .catch((e) => e);
      expect(insert.code).toBe("23514");
      await executeProjectCommand(w.pl, {
        projectId: w.P,
        operation: "link_task",
        id: w.MS,
        taskId: w.O,
      });
      const update = await pool
        .query("update project_milestone_task set task_id=$1 where task_id=$2", [w.R, w.O])
        .catch((e) => e);
      expect(update.code).toBe("23514");
    } finally {
      await pool.end();
    }
    expect(
      await db.select().from(projectMilestoneTask).where(eq(projectMilestoneTask.taskId, w.R)),
    ).toEqual([]);
    expect(
      (await db.select().from(activity)).filter(
        (a) => JSON.stringify(a).includes(w.R) && a.subjectType === "project",
      ),
    ).toEqual([]);
    await publishBoardTask(w.ldr, await preview(w.R));
    await executeProjectCommand(w.pl, {
      projectId: w.P,
      operation: "link_task",
      id: w.MS,
      taskId: w.R,
    });
    const links = await db
      .select()
      .from(projectMilestoneTask)
      .where(eq(projectMilestoneTask.taskId, w.R));
    expect(links).toHaveLength(1);
    expect((await task(w.R)).id).toBe(w.R);
  }, 30000);
});

describe("A5 hidden relationships survive ordinary edits", () => {
  it("keeps hidden decision context, hidden meeting links and redacted task origins", async () => {
    // Operations lead corrects a decision whose project (Q) and team (Research) they cannot read.
    await saveDecision(w.opl, { meetingId: w.M1, title: "Acc corrected", rationale: "x" }, w.D1);
    const [d] = await db.select().from(workspaceDecision).where(eq(workspaceDecision.id, w.D1));
    expect(d).toMatchObject({ projectId: w.Q, teamId: w.res, title: "Acc corrected" });
    expect(
      await failure(
        saveDecision(
          w.opl,
          { meetingId: w.M1, title: "x", rationale: "x", projectChange: "clear" },
          w.D1,
        ),
      ),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    expect(
      await failure(
        saveDecision(
          w.opl,
          { meetingId: w.M1, title: "x", rationale: "x", teamChange: "clear" },
          w.D1,
        ),
      ),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    const [after] = await db.select().from(workspaceDecision).where(eq(workspaceDecision.id, w.D1));
    expect(after).toMatchObject({ projectId: w.Q, teamId: w.res });
    // The Operations lead's register shows no hidden project name or ID.
    const register = JSON.stringify(await listDecisions(w.opl, w.M1));
    expect(register).not.toContain(w.Q);
    expect(register).not.toContain(SENT.hiddenProject);

    // Hidden meeting context link: leadership links Q; Operations lead can neither see nor remove it.
    await setMeetingContext(w.ldr, {
      meetingId: w.M1,
      kind: "project",
      targetId: w.Q,
      operation: "add",
    });
    expect(
      await failure(
        setMeetingContext(w.opl, {
          meetingId: w.M1,
          kind: "project",
          targetId: w.Q,
          operation: "remove",
        }),
      ),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    expect(
      await db
        .select()
        .from(workspaceMeetingProject)
        .where(eq(workspaceMeetingProject.projectId, w.Q)),
    ).toHaveLength(1);
    expect(JSON.stringify((await getMeetingWorkspace(w.opl, w.M1)).contextProjects)).not.toContain(
      w.Q,
    );

    // Contributor edits a published board task and a vertical-meeting task with redacted origins.
    await publishBoardTask(w.ldr, await preview(w.R));
    const visible = await getTask(w.pc, w.R);
    expect(visible).toMatchObject({
      meetingId: null,
      boardVisibility: null,
      publishedAt: null,
      publishedBy: null,
    });
    await saveTask(
      w.pc,
      {
        ...w.base,
        meetingId: "",
        teamId: w.dev,
        projectId: w.P,
        title: "Acc renamed",
        description: "",
      },
      w.R,
    );
    expect(await task(w.R)).toMatchObject({
      meetingId: w.M1,
      boardVisibility: "published",
      publishedBy: w.ldr,
    });
    expect(
      await failure(
        saveTask(
          w.pc,
          {
            ...w.base,
            meetingId: w.M2,
            teamId: w.dev,
            projectId: w.P,
            title: "x",
            description: "",
          },
          w.R,
        ),
      ),
    ).toMatchObject({ name: "WorkspaceAccessError" });
    expect((await getTask(w.pc, w.VT)).meetingId).toBeNull();
    await saveTask(
      w.pc,
      {
        ...w.base,
        meetingId: "",
        teamId: w.res,
        projectId: w.P,
        title: "Acc vt edit",
        description: "",
      },
      w.VT,
    );
    expect((await task(w.VT)).meetingId).toBe(w.VMT);
  }, 30000);
});

describe("A6 Operations demotion versus removal (policy clarification)", () => {
  it("demotion keeps board read and drops management; removal drops both", async () => {
    await setTeamAccess(w.adm, w.opl, w.ops, "member");
    const ws = await getMeetingWorkspace(w.opl, w.M1);
    expect(ws.canManage).toBe(false);
    expect(ws.record.title).toBe(SENT.meeting);
    expect(await failure(saveBoardMeeting(w.opl, w.board("x", DATES.m1), w.M1))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    expect(await failure(archiveMeeting(w.opl, w.M2))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    expect(await canCreateBoardMeeting(w.opl)).toBe(false);

    await setTeamAccess(w.adm, w.opl, w.ops, null);
    expect(await isBoardReader(w.opl)).toBe(false);
    expect(await failure(getMeetingWorkspace(w.opl, w.M1))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    expect(await listDecisions(w.opl)).toEqual([]);
  }, 30000);

  it("restricted assignee eligibility, revocation hiding, retained assignment and manager flag", async () => {
    expect(
      (
        await failure(
          saveTask(
            w.adm,
            {
              ...w.base,
              meetingId: "",
              teamId: w.dev,
              projectId: w.P,
              assigneeId: w.pc,
              title: SENT.task,
              description: SENT.taskDesc,
            },
            w.R,
          ),
        )
      ).message,
    ).toMatch(/^Assign restricted board action items only to board members/);
    await saveTask(
      w.adm,
      {
        ...w.base,
        meetingId: "",
        teamId: w.dev,
        projectId: w.P,
        assigneeId: w.opmPc,
        title: SENT.task,
        description: SENT.taskDesc,
      },
      w.R,
    );
    expect((await listAssignedTasks(w.opmPc)).map((t) => t.id)).toContain(w.R);
    await setTeamAccess(w.adm, w.opmPc, w.ops, null);
    expect((await listAssignedTasks(w.opmPc)).map((t) => t.id)).not.toContain(w.R);
    expect(await failure(getTask(w.opmPc, w.R))).toMatchObject({ name: "WorkspaceAccessError" });
    expect((await task(w.R)).assigneeId).toBe(w.opmPc);
    const item = (await getMeetingWorkspace(w.adm, w.M1)).actionItems.find((t) => t.id === w.R);
    expect(item?.assignmentNeedsReview).toBe(true);
    // Read-only board readers never see the management flag.
    const opmView = (await getMeetingWorkspace(w.opm, w.M1)).actionItems.find((t) => t.id === w.R);
    expect(opmView).toBeUndefined(); // opm cannot read project P at all
    expect(
      await db
        .select()
        .from(teamMembership)
        .where(and(eq(teamMembership.memberId, w.opmPc), eq(teamMembership.teamId, w.ops))),
    ).toEqual([]);
  }, 30000);

  it("leadership demotion removes publication and management on the next request", async () => {
    const pool = rawPool();
    try {
      await pool.query("update member set org_permission='member' where person_id=$1", [w.ldr]);
    } finally {
      await pool.end();
    }
    expect(await failure(publishBoardTask(w.ldr, await preview(w.R)))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    expect(await failure(getMeetingWorkspace(w.ldr, w.M1))).toMatchObject({
      name: "WorkspaceAccessError",
    });
    expect((await task(w.R)).boardVisibility).toBe("restricted");
  }, 30000);
});

describe("A7 publication binding and audience integrity (service level)", () => {
  it("rejects stale previews on content, assignee, project and vertical changes", async () => {
    const stale = await preview(w.R);
    const changes: [string, Record<string, string>][] = [
      ["content", { title: "Acc restricted wording edited after preview" }],
      ["assignee", { assigneeId: w.opmPc }],
      ["vertical", { teamId: w.res }],
    ];
    for (const [label, change] of changes) {
      const fresh = await task(w.R);
      await saveTask(
        w.adm,
        {
          ...w.base,
          meetingId: "",
          teamId: fresh.teamId,
          projectId: fresh.projectId ?? "",
          assigneeId: fresh.assigneeId ?? "",
          title: fresh.title,
          description: fresh.description,
          ...change,
        },
        w.R,
      );
      const e = await failure(publishBoardTask(w.ldr, stale));
      expect({ label, message: e.message }).toEqual({
        label,
        message: "The task or its audience changed. Open a new publication preview.",
      });
      expect((await task(w.R)).boardVisibility).toBe("restricted");
    }
    // Project change (to Q, participating Research) also invalidates.
    const moved = await saveTask(
      w.adm,
      {
        ...w.base,
        meetingId: "",
        teamId: w.res,
        projectId: w.Q,
        assigneeId: "",
        title: "x",
        description: "",
      },
      w.R,
    );
    expect(moved).toBe(w.R);
    expect((await failure(publishBoardTask(w.ldr, stale))).message).toMatch(/audience changed/);
    // Forged destination with the current version is also rejected.
    expect(
      (
        await failure(
          publishBoardTask(w.ldr, await preview(w.R, { projectId: w.P, teamId: w.dev })),
        )
      ).message,
    ).toMatch(/audience changed/);
  }, 30000);

  it("publishes once, preserves UUID and metadata, and redacts provenance in responses", async () => {
    const p = await preview(w.R);
    await publishBoardTask(w.ldr, p);
    const first = await task(w.R);
    const replay = await failure(publishBoardTask(w.ldr, p));
    expect(replay.message).toMatch(
      /Only restricted board action items can be published|audience changed/,
    );
    const second = await failure(publishBoardTask(w.adm, await preview(w.R)));
    expect(second.message).toBe("Only restricted board action items can be published.");
    expect(await task(w.R)).toEqual(first);
    const audits = (await db.select().from(activity)).filter((a) => a.verb === "task_published");
    expect(audits).toHaveLength(1);
    expect(audits[0]).toMatchObject({ subjectType: "meeting", subjectId: w.M1 });
    expect(JSON.stringify(audits[0])).not.toMatch(/ACCSENT|Acceptance public/);
    auth.memberId = w.pc;
    const response = await api({
      action: "status",
      id: w.R,
      status: "in_progress",
      expectedStatus: "todo",
    });
    const body = await response.json();
    expect(body.task).toMatchObject({
      id: w.R,
      meetingId: null,
      boardVisibility: null,
      publishedAt: null,
      publishedBy: null,
    });
    expect(JSON.stringify(body)).not.toContain(w.M1);
  }, 30000);

  it("requires the confirmed, version-bound workflow for later audience changes", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    const current = await task(w.R);
    const move = {
      ...w.base,
      meetingId: "",
      teamId: w.res,
      projectId: w.P,
      assigneeId: "",
      title: current.title,
      description: "",
    };
    expect((await failure(saveTask(w.pc, move, w.R))).message).toBe(
      "Confirm the new task audience before changing its project or vertical.",
    );
    expect(
      (await failure(saveTask(w.pc, { ...move, confirmAudience: "on" }, w.R))).message,
    ).toMatch(/Confirm the new task audience/);
    expect(
      (
        await failure(
          saveTask(
            w.pc,
            { ...move, confirmAudience: "on", expectedUpdatedAt: new Date(0).toISOString() },
            w.R,
          ),
        )
      ).name,
    ).toBe("TaskConflictError");
    // API ordinary save cannot bypass the workflow either.
    auth.memberId = w.pc;
    const bypass = await api({ action: "save", id: w.R, data: move });
    expect(bypass.status).toBe(400);
    expect((await task(w.R)).teamId).toBe(w.dev);
    await saveTask(
      w.pc,
      { ...move, confirmAudience: "on", expectedUpdatedAt: current.updatedAt.toISOString() },
      w.R,
    );
    expect(await task(w.R)).toMatchObject({
      teamId: w.res,
      meetingId: w.M1,
      boardVisibility: "published",
      publishedBy: w.ldr,
    });
    const audit = (await db.select().from(activity)).filter(
      (a) => a.verb === "task_audience_changed",
    );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({ subjectType: "meeting", subjectId: w.M1 });
  }, 30000);
});

describe("A8 audit payload hygiene for the whole fixture lifecycle", () => {
  it("never stores sentinel text, URLs or restricted IDs under project subjects", async () => {
    await publishBoardTask(w.ldr, await preview(w.R));
    await executeProjectCommand(w.pl, {
      projectId: w.P,
      operation: "link_task",
      id: w.MS,
      taskId: w.R,
    });
    await setTaskReview(w.ldr, { meetingId: w.M2, taskId: w.R, operation: "add" });
    await archiveTask(w.adm, w.R);
    const rows = await db.select().from(activity);
    const dump = JSON.stringify(rows);
    for (const s of Object.values(SENT)) expect(dump).not.toContain(s);
    expect(
      rows.filter((a) => a.subjectType === "project" && JSON.stringify(a).includes(w.RV)),
    ).toEqual([]);
    expect(await db.select().from(projectTask).where(eq(projectTask.id, w.R))).toMatchObject([
      { id: w.R, meetingId: w.M1, boardVisibility: "published" },
    ]);
  }, 30000);
});
