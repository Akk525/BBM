// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
// Independent Cycle 01 acceptance fixture. Synthetic data only; disposable test database only.
import { randomUUID } from "node:crypto";
import { db } from "@/db/client";
import { activity, member, person, projectTask } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { saveBoardMeeting, saveDecision, setMeetingAttendance } from "@/lib/meetings/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import { executeProjectCommand } from "@/lib/workspace/project-execution";
import {
  saveMeeting,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setProjectTeam,
} from "@/lib/workspace/service";
import { count, eq } from "drizzle-orm";
import { Pool } from "pg";
import { resetDb } from "../helpers/db";

/** Unique sentinels: any appearance on an unauthorized surface is a disclosure. */
export const SENT = {
  meeting: "ACCSENT-MEETING-TITLE-5c1e",
  agenda: "ACCSENT-AGENDA-9d2b",
  notes: "ACCSENT-NOTES-3a7f",
  minutes: "https://docs.example.com/accsent-minutes-77",
  decision: "ACCSENT-DECISION-4b8e",
  rationale: "ACCSENT-RATIONALE-1f6c",
  task: "ACCSENT-RESTRICTED-TASK-8e4d",
  taskDesc: "ACCSENT-RESTRICTED-DESC-2c9a",
  vtask: "ACCSENT-RESTRICTED-VERTICAL-6b3d",
  published: "Acceptance public walkthrough",
  hiddenProject: "ACCSENT-HIDDEN-PROJECT-Q-0e5f",
  verticalMeeting: "ACCSENT-RESEARCH-MEETING-7a1c",
} as const;

export const DATES = {
  m1: "2026-01-05T17:00:00Z",
  m2: "2026-02-05T17:00:00Z",
  m3: "2026-03-05T17:00:00Z",
};

export async function identity(
  displayName: string,
  orgPermission: "administrator" | "leadership" | "member" = "member",
) {
  const id = randomUUID();
  await db.insert(person).values({ id, kind: "member" });
  await db.insert(member).values({ personId: id, displayName, orgPermission });
  return id;
}

export async function failure(command: Promise<unknown>) {
  try {
    await command;
  } catch (error) {
    if (error instanceof Error)
      return {
        name: error.constructor.name,
        message: error.message,
        code: (error as { code?: string }).code,
      };
    throw error;
  }
  throw new Error("Expected the command to fail");
}

export async function task(id: string) {
  const [row] = await db.select().from(projectTask).where(eq(projectTask.id, id));
  if (!row) throw new Error("missing task");
  return row;
}

export async function activityCount() {
  const [row] = await db.select({ n: count() }).from(activity);
  return row?.n ?? 0;
}

export async function preview(taskId: string, overrides: Record<string, string> = {}) {
  const row = await task(taskId);
  return {
    taskId,
    teamId: row.teamId,
    projectId: row.projectId ?? "",
    assigneeId: row.assigneeId ?? "",
    expectedUpdatedAt: row.updatedAt.toISOString(),
    title: SENT.published,
    description: "",
    confirm: "on",
    ...overrides,
  };
}

export function rawPool() {
  return new Pool({ connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL) });
}

/** Waits until `n` backends in this database are blocked on a heavyweight lock. */
export async function waitForLockWaiters(pool: Pool, n: number) {
  for (let attempt = 0; attempt < 300; attempt++) {
    const { rows } = await pool.query(
      "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'",
    );
    if ((rows[0]?.n ?? 0) >= n) return rows[0].n as number;
    await new Promise((r) => setTimeout(r, 10));
  }
  throw new Error(`Expected ${n} queued lock waiter(s)`);
}

export type World = Awaited<ReturnType<typeof world>>;

export async function world() {
  await resetDb();
  const adm = await identity("Acc Administrator", "administrator");
  const ldr = await identity("Acc Leadership", "leadership");
  const opl = await identity("Acc Operations Lead");
  const oplPl = await identity("Acc Operations Lead Project Lead");
  const opm = await identity("Acc Operations Member");
  const opmPc = await identity("Acc Operations Member Contributor");
  const pl = await identity("Acc Project Lead");
  const pc = await identity("Acc Project Contributor");
  const pv = await identity("Acc Project Viewer");
  const vm = await identity("Acc Development Member");
  const att = await identity("Acc Attendee");
  const out = await identity("Acc Outsider");

  const ops = await saveTeam(adm, {
    name: "Operations / Partnerships",
    slug: "operations-partnerships",
    description: "",
  });
  const dev = await saveTeam(adm, { name: "Development", slug: "development", description: "" });
  const res = await saveTeam(adm, { name: "Research", slug: "research", description: "" });
  await setTeamAccess(adm, opl, ops, "lead");
  await setTeamAccess(adm, oplPl, ops, "lead");
  await setTeamAccess(adm, opm, ops, "member");
  await setTeamAccess(adm, opmPc, ops, "member");
  for (const m of [pl, pc, vm, opmPc]) await setTeamAccess(adm, m, dev, "member");
  await setTeamAccess(adm, att, res, "member");

  const P = await saveProject(adm, {
    name: "Acc Project P",
    description: "",
    teamId: dev,
    type: "development",
    status: "active",
    dueDate: "",
  });
  await setProjectTeam(adm, P, res, true);
  await setProjectMember(adm, P, pl, "lead");
  await setProjectMember(adm, P, oplPl, "lead");
  await setProjectMember(adm, P, pc, "contributor");
  await setProjectMember(adm, P, opmPc, "contributor");
  await setProjectMember(adm, P, pv, "viewer");
  const Q = await saveProject(adm, {
    name: SENT.hiddenProject,
    description: "",
    teamId: res,
    type: "research",
    status: "active",
    dueDate: "",
  });

  const board = (title: string, heldAt: string) => ({
    title,
    heldAt,
    agenda: SENT.agenda,
    notes: SENT.notes,
    status: "held",
    minutesUrl: SENT.minutes,
    minutesSectionUrl: "",
  });
  const M1 = await saveBoardMeeting(ldr, board(SENT.meeting, DATES.m1));
  const M2 = await saveBoardMeeting(ldr, board("Acc later board meeting", DATES.m2));
  await setMeetingAttendance(ldr, { meetingId: M1, memberId: att, status: "present" });
  await setMeetingAttendance(ldr, { meetingId: M1, memberId: pc, status: "present" });
  const D1 = await saveDecision(ldr, {
    meetingId: M1,
    title: SENT.decision,
    rationale: SENT.rationale,
    projectId: Q,
    teamId: res,
  });

  const base = {
    assigneeId: "",
    status: "todo",
    priority: "high",
    dueDate: "2026-01-20",
  };
  const R = await saveTask(adm, {
    ...base,
    meetingId: M1,
    teamId: dev,
    projectId: P,
    title: SENT.task,
    description: SENT.taskDesc,
  });
  const RV = await saveTask(adm, {
    ...base,
    meetingId: M1,
    teamId: dev,
    projectId: "",
    title: SENT.vtask,
    description: SENT.taskDesc,
  });
  const O = await saveTask(adm, {
    ...base,
    meetingId: "",
    teamId: dev,
    projectId: P,
    title: "Acc ordinary task",
    description: "",
  });
  const VMT = await saveMeeting(adm, {
    teamId: res,
    title: SENT.verticalMeeting,
    agenda: "",
    notes: "",
    heldAt: DATES.m1,
  });
  const VT = await saveTask(adm, {
    ...base,
    meetingId: VMT,
    teamId: res,
    projectId: P,
    title: "Acc vertical-meeting task",
    description: "",
  });
  const MS = await executeProjectCommand(pl, {
    projectId: P,
    operation: "create_milestone",
    title: "Acc milestone",
    description: "",
    targetDate: "",
  });
  return {
    adm,
    ldr,
    opl,
    oplPl,
    opm,
    opmPc,
    pl,
    pc,
    pv,
    vm,
    att,
    out,
    ops,
    dev,
    res,
    P,
    Q,
    M1,
    M2,
    D1,
    R,
    RV,
    O,
    VMT,
    VT,
    MS,
    board,
    base,
  };
}
