import { db } from "@/db/client";
import {
  activity,
  meetingTaskReview,
  member,
  person,
  projectTask,
  workspaceDecision,
  workspaceMeeting,
  workspaceMeetingAttendee,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  archiveDecision,
  archiveMeeting,
  getLatestMinutesUrl,
  getMeetingWorkspace,
  listDecisions,
  listMeetingDirectory,
  publishBoardTask as publishBoundBoardTask,
  saveBoardMeeting,
  saveDecision as saveDecisionWithRationale,
  setMeetingAttendance,
  setMeetingContext,
  setTaskReview,
} from "@/lib/meetings/service";
import {
  getTask,
  getTeamBoard,
  listAssignedTasks,
  listMeetingTasks,
  listReadableTasks,
} from "@/lib/tasks/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import {
  getContent,
  getProject,
  listDocuments,
  listMeetings,
  listTasks,
  saveMeeting,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setTaskStatus,
} from "@/lib/workspace/service";
import { eq, sql } from "drizzle-orm";
import { Pool } from "pg";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

async function addMember(
  name: string,
  permission: "administrator" | "leadership" | "member" = "member",
) {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw Error("fixture");
  await db.insert(member).values({ personId: p.id, displayName: name, orgPermission: permission });
  return p.id;
}

const SECRET = "Confidential sponsor negotiation detail";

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

describe("Slice 04 board meetings and decisions", () => {
  let admin: string;
  let chair: string;
  let ops: string;
  let devLead: string;
  let contributor: string;
  let outsider: string;
  let development: string;
  let operations: string;
  let research: string;
  let projectId: string;
  let boardMeeting: string;

  const board = (title = "October board meeting", extra: Record<string, string> = {}) => ({
    title,
    heldAt: "2026-10-05T23:00:00Z",
    agenda: `Agenda: ${SECRET}`,
    notes: `Notes: ${SECRET}`,
    status: "held",
    minutesUrl: "https://docs.google.com/document/d/running-minutes/edit",
    minutesSectionUrl: "https://docs.google.com/document/d/running-minutes/edit#heading=h.oct",
    ...extra,
  });
  const action = (
    meetingId: string,
    overrides: Partial<Record<string, string>> = {},
  ): Record<string, string> => ({
    meetingId,
    teamId: development,
    projectId,
    assigneeId: "",
    title: `Follow up: ${SECRET}`,
    description: `Board context: ${SECRET}`,
    status: "todo",
    priority: "high",
    dueDate: "2026-10-12",
    ...overrides,
  });

  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Admin", "administrator");
    chair = await addMember("Board chair", "leadership");
    ops = await addMember("Operations member");
    devLead = await addMember("Development lead");
    contributor = await addMember("Contributor");
    outsider = await addMember("Outsider");
    development = await saveTeam(admin, {
      name: "Development",
      slug: "development",
      description: "",
    });
    operations = await saveTeam(admin, {
      name: "Operations & Partnerships",
      slug: "operations-partnerships",
      description: "",
    });
    research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    await setTeamAccess(admin, ops, operations, "member");
    await setTeamAccess(admin, devLead, development, "lead");
    await setTeamAccess(admin, contributor, development, "member");
    projectId = await saveProject(devLead, {
      name: "Sponsor portal",
      description: "",
      teamId: development,
      type: "development",
      status: "active",
      dueDate: "",
    });
    await setProjectMember(devLead, projectId, contributor, "contributor");
    await setProjectMember(devLead, projectId, chair, "contributor");
    boardMeeting = await saveBoardMeeting(chair, board());
  });
  afterEach(() => vi.restoreAllMocks());

  it("preserves vertical meetings, their team scope and legacy constraints", async () => {
    const vertical = await saveMeeting(devLead, {
      teamId: development,
      title: "Dev sync",
      agenda: "",
      notes: "Vertical notes",
      heldAt: "2026-10-01T15:00:00Z",
    });
    const [row] = await db.select().from(workspaceMeeting).where(eq(workspaceMeeting.id, vertical));
    expect(row).toMatchObject({ kind: "vertical", teamId: development, status: null });
    expect((await getContent(contributor, "meeting", vertical)).record.title).toBe("Dev sync");
    expect((await listMeetings(contributor)).map((m) => m.record.id)).toEqual([vertical]);
    // Board readers gain no vertical meeting access; board meetings never reach the team-content path.
    expect((await listMeetings(ops)).map((m) => m.record.id)).toEqual([boardMeeting]);
    await expect(getMeetingWorkspace(ops, vertical)).rejects.toThrow();
    await expect(getContent(chair, "meeting", boardMeeting)).rejects.toThrow();
    expect((await getMeetingWorkspace(contributor, vertical)).canManage).toBe(false);
    expect((await getMeetingWorkspace(devLead, vertical)).canManage).toBe(true);
    // Legacy-shaped writers default to vertical; invalid kind/scope combinations are rejected.
    await expect(
      db
        .insert(workspaceMeeting)
        .values({ title: "No team", heldAt: new Date(), createdBy: admin }),
    ).rejects.toThrow();
    await expect(
      db.insert(workspaceMeeting).values({
        kind: "board",
        teamId: development,
        status: "held",
        title: "Owned board",
        heldAt: new Date(),
        createdBy: admin,
      }),
    ).rejects.toThrow();
    await expect(
      db.update(workspaceMeeting).set({ kind: "board" }).where(eq(workspaceMeeting.id, vertical)),
    ).rejects.toThrow();
  });

  it("creates organization-level board meetings only with board management authority", async () => {
    const [row] = await db
      .select()
      .from(workspaceMeeting)
      .where(eq(workspaceMeeting.id, boardMeeting));
    expect(row).toMatchObject({ kind: "board", teamId: null, status: "held", createdBy: chair });
    expect(await saveBoardMeeting(admin, board("Admin meeting"))).toEqual(expect.any(String));
    for (const actor of [ops, devLead, contributor, outsider])
      await expect(saveBoardMeeting(actor, board("Denied"))).rejects.toThrow();
    await saveBoardMeeting(chair, board("Renamed", { status: "held" }), boardMeeting);
    await expect(saveBoardMeeting(ops, board("Hijack"), boardMeeting)).rejects.toThrow();
    await expect(
      saveBoardMeeting(chair, board("Bad link", { minutesUrl: "javascript:alert(1)" })),
    ).rejects.toThrow();
    expect(await getLatestMinutesUrl(chair)).toBe(board().minutesUrl);
    expect(await getLatestMinutesUrl(ops)).toBeNull();
  });

  it("restricts board meeting names, dates, notes, links, counts and decisions to board readers", async () => {
    await saveDecision(chair, {
      meetingId: boardMeeting,
      title: "Approve sponsor tier",
      rationale: SECRET,
    });
    await setMeetingAttendance(chair, {
      meetingId: boardMeeting,
      memberId: outsider,
      status: "present",
    });
    for (const reader of [admin, chair, ops]) {
      expect((await listMeetingDirectory(reader)).map((m) => m.id)).toContain(boardMeeting);
      expect((await getMeetingWorkspace(reader, boardMeeting)).record.minutesUrl).toBe(
        board().minutesUrl,
      );
      expect(await listDecisions(reader)).toHaveLength(1);
    }
    expect((await getMeetingWorkspace(ops, boardMeeting)).canManage).toBe(false);
    for (const denied of [devLead, contributor, outsider]) {
      expect(await listMeetingDirectory(denied)).toEqual([]);
      expect(await listMeetings(denied)).toEqual([]);
      expect(await listDecisions(denied)).toEqual([]);
      await expect(getMeetingWorkspace(denied, boardMeeting)).rejects.toThrow();
    }
    // The minutes link is a restricted meeting-level reference, not a team document.
    expect(await listDocuments(admin)).toEqual([]);
    // Revoking Operations membership removes board read on the next request.
    await setTeamAccess(admin, ops, operations, null);
    await expect(getMeetingWorkspace(ops, boardMeeting)).rejects.toThrow();
  });

  it("manages typed attendance without granting access or leaking names into audits", async () => {
    await setMeetingAttendance(chair, {
      meetingId: boardMeeting,
      memberId: outsider,
      status: "present",
    });
    await setMeetingAttendance(chair, {
      meetingId: boardMeeting,
      memberId: outsider,
      status: "remote",
    });
    await setMeetingAttendance(chair, {
      meetingId: boardMeeting,
      memberId: ops,
      status: "excused",
    });
    const detail = await getMeetingWorkspace(chair, boardMeeting);
    expect(detail.attendees.map((a) => [a.name, a.status])).toEqual([
      ["Operations member", "excused"],
      ["Outsider", "remote"],
    ]);
    await expect(getMeetingWorkspace(outsider, boardMeeting)).rejects.toThrow();
    await expect(
      setMeetingAttendance(ops, { meetingId: boardMeeting, memberId: ops, status: "present" }),
    ).rejects.toThrow();
    await setMeetingAttendance(chair, { meetingId: boardMeeting, memberId: ops, status: "remove" });
    expect(
      await db
        .select()
        .from(workspaceMeetingAttendee)
        .where(eq(workspaceMeetingAttendee.memberId, ops)),
    ).toEqual([]);
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, devLead));
    await expect(
      setMeetingAttendance(chair, {
        meetingId: boardMeeting,
        memberId: devLead,
        status: "present",
      }),
    ).rejects.toThrow("active member");
    const events = await db.select().from(activity).where(eq(activity.subjectType, "meeting"));
    expect(events.map((e) => e.verb)).toEqual(
      expect.arrayContaining(["created", "attendance_recorded", "attendance_removed"]),
    );
    expect(JSON.stringify(events)).not.toMatch(/Outsider|Operations member|Confidential/);
  });

  it("keeps decisions confidential and preserves superseded history with typed lineage", async () => {
    const first = await saveDecision(chair, {
      meetingId: boardMeeting,
      title: "Choose sponsor tier A",
      decidedOn: "2026-10-05",
      description: SECRET,
      rationale: "Initial pricing",
      teamId: operations,
      projectId,
    });
    const next = await saveBoardMeeting(
      chair,
      board("November board meeting", { heldAt: "2026-11-05T23:00:00Z" }),
    );
    const second = await saveDecision(chair, {
      meetingId: next,
      title: "Choose sponsor tier B",
      rationale: "Sponsor feedback",
      supersedesDecisionId: first,
    });
    const decisions = await listDecisions(chair);
    expect(decisions.find((d) => d.record.id === first)).toMatchObject({
      superseded: true,
      supersededById: second,
      projectName: "Sponsor portal",
      responsibleTeamName: "Operations & Partnerships",
      record: { title: "Choose sponsor tier A", description: SECRET, decidedOn: "2026-10-05" },
    });
    expect(decisions.find((d) => d.record.id === second)?.record.supersedesDecisionId).toBe(first);
    // Only one successor; immutable lineage and origin; same confidentiality scope only.
    await expect(
      saveDecision(chair, { meetingId: next, title: "Again", supersedesDecisionId: first }),
    ).rejects.toThrow("already been superseded");
    const vertical = await saveMeeting(devLead, {
      teamId: development,
      title: "Dev sync",
      agenda: "",
      notes: "",
      heldAt: "2026-10-01T15:00:00Z",
    });
    const verticalDecision = await saveDecision(devLead, { meetingId: vertical, title: "Use RFC" });
    await expect(
      saveDecision(chair, {
        meetingId: next,
        title: "Cross",
        supersedesDecisionId: verticalDecision,
      }),
    ).rejects.toThrow();
    await expect(
      db.insert(workspaceDecision).values({
        meetingId: next,
        title: "Direct cross-scope",
        supersedesDecisionId: verticalDecision,
        createdBy: admin,
      }),
    ).rejects.toThrow();
    await expect(
      db
        .update(workspaceDecision)
        .set({ meetingId: vertical })
        .where(eq(workspaceDecision.id, second)),
    ).rejects.toThrow();
    // Ops readers see the decision but not the related project they cannot read.
    expect((await listDecisions(ops)).find((d) => d.record.id === first)).toMatchObject({
      projectName: null,
      projectRestricted: true,
      record: { projectId: null },
    });
    for (const denied of [devLead, contributor, outsider])
      expect((await listDecisions(denied)).map((d) => d.record.id)).toEqual(
        [verticalDecision].filter(() => denied !== outsider),
      );
    await expect(saveDecision(ops, { meetingId: boardMeeting, title: "No" })).rejects.toThrow();
    await expect(saveDecision(devLead, { meetingId: boardMeeting, title: "No" })).rejects.toThrow();
    await archiveDecision(chair, second);
    expect((await listDecisions(chair)).find((d) => d.record.id === first)?.superseded).toBe(true);
    const events = await db.select().from(activity).where(eq(activity.subjectType, "decision"));
    expect(events.map((e) => e.verb)).toEqual(
      expect.arrayContaining(["created", "superseded", "archived"]),
    );
    expect(JSON.stringify(events)).not.toContain(SECRET);
  });

  it("creates one canonical restricted task from a board meeting, preserving task authority and assignment rules", async () => {
    const taskId = await saveTask(chair, action(boardMeeting, { assigneeId: chair }));
    const rows = await db.select().from(projectTask);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: taskId,
      meetingId: boardMeeting,
      boardVisibility: "restricted",
      teamId: development,
      projectId,
      assigneeId: chair,
    });
    // Restricted work is assignable only to board members who are otherwise eligible.
    await expect(
      saveTask(chair, action(boardMeeting, { assigneeId: contributor })),
    ).rejects.toThrow("Assign restricted board action items");
    await expect(saveTask(chair, action(boardMeeting, { assigneeId: ops }))).rejects.toThrow(
      "project leads or contributors",
    );
    await expect(saveTask(chair, action(boardMeeting, { teamId: research }))).rejects.toThrow(
      "participating vertical",
    );
    // Board-origin creation requires both board management and the existing task authority.
    await expect(saveTask(devLead, action(boardMeeting))).rejects.toThrow();
    await expect(saveTask(ops, action(boardMeeting))).rejects.toThrow();
    await expect(saveTask(chair, action(boardMeeting, { projectId: "" }))).rejects.toThrow(); // leadership is not a Development lead: standalone authority unchanged
    await setTeamAccess(admin, ops, development, "member");
    const standalone = await saveTask(
      admin,
      action(boardMeeting, { projectId: "", assigneeId: ops }),
    );
    expect((await getTask(ops, standalone)).boardVisibility).toBe("restricted");
    // Board origin cannot be attached to an existing task.
    const ordinary = await saveTask(devLead, action("", { title: "Ordinary" }));
    await expect(
      saveTask(chair, action(boardMeeting, { title: "Ordinary" }), ordinary),
    ).rejects.toThrow();
    const events = await db.select().from(activity).where(eq(activity.verb, "action_item_created"));
    expect(events[0]).toMatchObject({ subjectType: "meeting", subjectId: boardMeeting });
    expect(JSON.stringify(await db.select().from(activity))).not.toContain(SECRET);
  });

  it("hides restricted work and meeting provenance on every task surface until explicitly published", async () => {
    const taskId = await saveTask(chair, action(boardMeeting));
    const surfaces = async (actor: string) => ({
      listTasks: (await listTasks(actor)).map((t) => t.id),
      assigned: (await listTasks(actor, { assigned: true })).map((t) => t.id),
      project: (await getProject(actor, projectId)).tasks.map((t) => t.id),
      board: (await getTeamBoard(actor, development)).tasks.map((t) => t.id),
      readable: (await listReadableTasks(actor)).map((t) => t.id),
      mine: (await listAssignedTasks(actor)).map((t) => t.id),
    });
    expect(await surfaces(contributor)).toEqual({
      listTasks: [],
      assigned: [],
      project: [],
      board: [],
      readable: [],
      mine: [],
    });
    expect((await surfaces(devLead)).project).toEqual([]);
    await expect(getTask(contributor, taskId)).rejects.toThrow();
    await expect(setTaskStatus(devLead, taskId, "done")).rejects.toThrow();
    await expect(saveTask(devLead, action("", { title: "Edit" }), taskId)).rejects.toThrow();
    // Operations can read the meeting but not the project: intersection, never a widening.
    expect((await listReadableTasks(ops)).map((t) => t.id)).toEqual([]);
    expect((await getMeetingWorkspace(ops, boardMeeting)).actionItems).toEqual([]);
    expect((await getMeetingWorkspace(chair, boardMeeting)).actionItems.map((t) => t.id)).toEqual([
      taskId,
    ]);
    expect((await getTask(chair, taskId)).meetingId).toBe(boardMeeting);

    await expect(
      publishBoardTask(ops, { taskId, title: "Publish", description: "", confirm: "on" }),
    ).rejects.toThrow();
    await expect(
      publishBoardTask(devLead, { taskId, title: "Publish", description: "", confirm: "on" }),
    ).rejects.toThrow();
    await expect(
      publishBoardTask(chair, { taskId, title: "Publish", description: "" }),
    ).rejects.toThrow();
    await publishBoardTask(chair, {
      taskId,
      title: "Prepare sponsor portal demo",
      description: "Demo for the partner call.",
      confirm: "on",
    });
    await expect(
      publishBoardTask(chair, { taskId, title: "Again", description: "", confirm: "on" }),
    ).rejects.toThrow("Only restricted");
    const after = await surfaces(contributor);
    expect(after.listTasks).toEqual([taskId]);
    expect(after.project).toEqual([taskId]);
    expect(after.board).toEqual([taskId]);
    const seen = await getTask(contributor, taskId);
    expect(seen).toMatchObject({
      id: taskId,
      title: "Prepare sponsor portal demo",
      meetingId: null,
      boardVisibility: null,
      publishedAt: null,
      publishedBy: null,
    });
    expect(JSON.stringify(await listTasks(contributor))).not.toContain(boardMeeting);
    expect(JSON.stringify(await getTeamBoard(contributor, development))).not.toContain(
      boardMeeting,
    );
    expect(await listMeetingTasks(contributor, boardMeeting)).toEqual([]);
    // Ordinary editors can now assign and edit; the hidden origin survives their saves.
    await saveTask(
      devLead,
      { ...action("", { assigneeId: contributor, title: "Prepare demo" }), meetingId: "" },
      taskId,
    );
    await setTaskStatus(contributor, taskId, "in_progress");
    expect((await listAssignedTasks(contributor)).map((t) => t.id)).toEqual([taskId]);
    const [stored] = await db.select().from(projectTask).where(eq(projectTask.id, taskId));
    expect(stored).toMatchObject({
      meetingId: boardMeeting,
      boardVisibility: "published",
      publishedBy: chair,
      status: "in_progress",
    });
    expect(await db.select().from(projectTask)).toHaveLength(1);
    // Publication is one-way and provenance is immutable, also for direct writers.
    await expect(
      db
        .update(projectTask)
        .set({ boardVisibility: "restricted", publishedAt: null, publishedBy: null })
        .where(eq(projectTask.id, taskId)),
    ).rejects.toThrow();
    await expect(
      db.update(projectTask).set({ meetingId: null }).where(eq(projectTask.id, taskId)),
    ).rejects.toThrow();
    const published = await db.select().from(activity).where(eq(activity.verb, "task_published"));
    expect(published[0]).toMatchObject({ subjectType: "meeting", subjectId: boardMeeting });
    expect(published[0]?.payload.fields).toEqual(
      expect.arrayContaining(["taskId", "boardVisibility", "title", "description"]),
    );
    expect(JSON.stringify(published)).not.toContain("Prepare sponsor portal demo");
  });

  it("carries action items into later meetings by review, without cloning or changing status", async () => {
    const taskId = await saveTask(chair, action(boardMeeting, { assigneeId: chair }));
    await setTaskStatus(chair, taskId, "blocked");
    const november = await saveBoardMeeting(
      chair,
      board("November board meeting", { heldAt: "2026-11-05T23:00:00Z" }),
    );
    const december = await saveBoardMeeting(
      chair,
      board("December board meeting", { heldAt: "2026-12-05T23:00:00Z" }),
    );
    const before = await getMeetingWorkspace(chair, november);
    expect(before.candidates.map((t) => [t.id, t.category, t.originTitle])).toEqual([
      [taskId, "overdue", "October board meeting"],
    ]);
    await setTaskReview(chair, { meetingId: november, taskId, operation: "add" });
    await setTaskReview(chair, { meetingId: november, taskId, operation: "add" });
    await setTaskStatus(chair, taskId, "done");
    await setTaskReview(chair, { meetingId: december, taskId, operation: "add" });
    expect(await db.select().from(projectTask)).toHaveLength(1);
    const reviews = await db.select().from(meetingTaskReview);
    expect(reviews.map((r) => [r.meetingId, r.statusAtReview]).sort()).toEqual(
      [
        [november, "blocked"],
        [december, "done"],
      ].sort(),
    );
    const [task] = await db.select().from(projectTask);
    expect(task).toMatchObject({ meetingId: boardMeeting, status: "done" });
    const detail = await getMeetingWorkspace(chair, november);
    expect(detail.reviewed[0]).toMatchObject({
      id: taskId,
      statusAtReview: "blocked",
      status: "done",
    });
    expect(detail.candidates).toEqual([]);
    expect((await getMeetingWorkspace(chair, december)).reviewed[0]?.statusAtReview).toBe("done");
    await expect(
      setTaskReview(chair, { meetingId: boardMeeting, taskId, operation: "add" }),
    ).rejects.toThrow("originated in this meeting");
    await expect(
      setTaskReview(ops, { meetingId: november, taskId, operation: "add" }),
    ).rejects.toThrow();
    // Reviews are filtered by independent task readability.
    expect((await getMeetingWorkspace(ops, november)).reviewed).toEqual([]);
    const vertical = await saveMeeting(devLead, {
      teamId: development,
      title: "Dev sync",
      agenda: "",
      notes: "",
      heldAt: "2026-10-01T15:00:00Z",
    });
    await expect(
      db.insert(meetingTaskReview).values({
        meetingId: vertical,
        taskId,
        statusAtReview: "done",
        reviewedBy: admin,
      }),
    ).rejects.toThrow();
    await setTaskReview(chair, { meetingId: december, taskId, operation: "remove" });
    expect(await db.select().from(meetingTaskReview)).toHaveLength(1);
  });

  it("links discussed verticals and projects without granting access to either side", async () => {
    await setMeetingContext(chair, {
      meetingId: boardMeeting,
      kind: "project",
      targetId: projectId,
      operation: "add",
    });
    await setMeetingContext(chair, {
      meetingId: boardMeeting,
      kind: "team",
      targetId: research,
      operation: "add",
    });
    expect((await getMeetingWorkspace(chair, boardMeeting)).contextProjects).toEqual([
      { id: projectId, name: "Sponsor portal" },
    ]);
    expect((await getMeetingWorkspace(ops, boardMeeting)).contextProjects).toEqual([]);
    expect((await getMeetingWorkspace(ops, boardMeeting)).contextTeams).toEqual([]);
    expect((await getMeetingWorkspace(chair, boardMeeting)).contextTeams.map((t) => t.id)).toEqual([
      research,
    ]);
    await expect(getMeetingWorkspace(contributor, boardMeeting)).rejects.toThrow();
    await expect(
      setMeetingContext(ops, {
        meetingId: boardMeeting,
        kind: "team",
        targetId: development,
        operation: "add",
      }),
    ).rejects.toThrow();
    await setMeetingContext(chair, {
      meetingId: boardMeeting,
      kind: "project",
      targetId: projectId,
      operation: "remove",
    });
    expect((await getMeetingWorkspace(chair, boardMeeting)).contextProjects).toEqual([]);
  });

  it("archives board meetings with board authority and makes them read-only", async () => {
    await expect(archiveMeeting(ops, boardMeeting)).rejects.toThrow();
    await archiveMeeting(chair, boardMeeting);
    expect(await listMeetingDirectory(chair)).toEqual([]);
    const detail = await getMeetingWorkspace(chair, boardMeeting);
    expect(detail.canManage).toBe(false);
    await expect(saveDecision(chair, { meetingId: boardMeeting, title: "Late" })).rejects.toThrow();
    await expect(saveTask(chair, action(boardMeeting))).rejects.toThrow();
    expect((await db.select().from(activity).where(eq(activity.verb, "archived"))).length).toBe(1);
  });

  it.each([
    ["meeting creation", () => saveBoardMeeting(chair, board("Rolled back"))],
    ["meeting edit", () => saveBoardMeeting(chair, board("Rolled back edit"), boardMeeting)],
    [
      "attendance",
      () =>
        setMeetingAttendance(chair, { meetingId: boardMeeting, memberId: ops, status: "present" }),
    ],
    ["decision", () => saveDecision(chair, { meetingId: boardMeeting, title: "Rolled back" })],
    [
      "context",
      () =>
        setMeetingContext(chair, {
          meetingId: boardMeeting,
          kind: "team",
          targetId: research,
          operation: "add",
        }),
    ],
    ["action item", () => saveTask(chair, action(boardMeeting, { title: "Rolled back" }))],
    ["archival", () => archiveMeeting(chair, boardMeeting)],
  ])("rolls back %s when its audit fails", async (_name, write) => {
    const snapshot = async () =>
      (
        await db.execute<{ row: string }>(sql`
          select row_to_json(m)::text as row from workspace_meeting m
          union all select row_to_json(d)::text from workspace_decision d
          union all select row_to_json(a)::text from workspace_meeting_attendee a
          union all select row_to_json(t)::text from workspace_meeting_team t
          union all select row_to_json(p)::text from project_task p
          union all select row_to_json(x)::text from activity x
          order by 1`)
      ).rows;
    const before = await snapshot();
    vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(
      new Error("Audit unavailable"),
    );
    await expect(write()).rejects.toThrow("Audit unavailable");
    expect(await snapshot()).toEqual(before);
  });

  it.each(["publication", "review"] as const)(
    "rolls back task %s when its audit fails",
    async (mode) => {
      const taskId = await saveTask(chair, action(boardMeeting));
      const later = await saveBoardMeeting(
        chair,
        board("Later", { heldAt: "2026-11-05T23:00:00Z" }),
      );
      const before = {
        task: await db.select().from(projectTask),
        reviews: await db.select().from(meetingTaskReview),
        activity: await db.select().from(activity),
      };
      vi.spyOn(audit, "recordWorkspaceActivity").mockRejectedValueOnce(
        new Error("Audit unavailable"),
      );
      await expect(
        mode === "publication"
          ? publishBoardTask(chair, { taskId, title: "P", description: "", confirm: "on" })
          : setTaskReview(chair, { meetingId: later, taskId, operation: "add" }),
      ).rejects.toThrow("Audit unavailable");
      expect({
        task: await db.select().from(projectTask),
        reviews: await db.select().from(meetingTaskReview),
        activity: await db.select().from(activity),
      }).toEqual(before);
    },
  );

  it.each(["decision", "meeting", "publication"] as const)(
    "denies a queued %s write after concurrent leadership revocation",
    async (mode) => {
      const taskId = mode === "publication" ? await saveTask(chair, action(boardMeeting)) : null;
      const task = taskId ? await getTask(chair, taskId) : null;
      const pool = new Pool({
        connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
      });
      const blocker = await pool.connect();
      const pending: Promise<unknown>[] = [];
      try {
        await blocker.query("BEGIN");
        await blocker.query("select person_id from member where person_id=$1 for update", [chair]);
        const write =
          mode === "decision"
            ? saveDecision(chair, { meetingId: boardMeeting, title: "Queued" })
            : mode === "meeting"
              ? saveBoardMeeting(chair, board("Queued"))
              : publishBoundBoardTask(chair, {
                  taskId: taskId ?? "",
                  expectedUpdatedAt: task?.updatedAt.toISOString(),
                  projectId: task?.projectId ?? "",
                  teamId: task?.teamId,
                  assigneeId: task?.assigneeId ?? "",
                  title: "Queued",
                  description: "",
                  confirm: "on",
                });
        const result = write.then(
          () => "unexpected write",
          () => "denied",
        );
        pending.push(result);
        let queued = false;
        for (let attempt = 0; attempt < 200 && !queued; attempt++) {
          const waiting = await pool.query(
            "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock'",
          );
          queued = (waiting.rows[0]?.n ?? 0) >= 1;
          if (!queued) await new Promise((resolve) => setTimeout(resolve, 10));
        }
        expect(queued).toBe(true);
        await blocker.query("update member set org_permission='member' where person_id=$1", [
          chair,
        ]);
        await blocker.query("COMMIT");
        expect(await result).toBe("denied");
        expect(await db.select().from(workspaceDecision)).toEqual([]);
        expect(await db.select().from(workspaceMeeting)).toHaveLength(1);
        if (taskId)
          expect((await db.select().from(projectTask))[0]?.boardVisibility).toBe("restricted");
      } finally {
        await blocker.query("ROLLBACK");
        await Promise.allSettled(pending);
        blocker.release();
        await pool.end();
      }
    },
    10000,
  );

  it("keeps confidential meeting text out of every audit payload", async () => {
    await saveBoardMeeting(chair, board("Edited", { notes: `${SECRET} 2` }), boardMeeting);
    await saveDecision(chair, { meetingId: boardMeeting, title: SECRET, rationale: SECRET });
    const taskId = await saveTask(chair, action(boardMeeting));
    await publishBoardTask(chair, { taskId, title: SECRET, description: SECRET, confirm: "on" });
    const events = await db.select().from(activity);
    expect(events.length).toBeGreaterThan(4);
    expect(JSON.stringify(events)).not.toMatch(/Confidential|docs\.google|Agenda|Notes:/);
    const edit = events.find((e) => e.subjectType === "meeting" && e.verb === "updated");
    expect(edit?.payload.fields).toEqual(expect.arrayContaining(["title", "notes"]));
  });
});
