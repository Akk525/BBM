import { db } from "@/db/client";
import {
  member,
  person,
  project,
  projectMembership,
  projectTask,
  team,
  teamMembership,
  workspaceEvent,
} from "@/db/schema";
import { archiveDecision, listDecisions, saveDecision } from "@/lib/meetings/service";
import { listAssignedTasks } from "@/lib/tasks/service";
import {
  approveTask,
  archiveContent,
  archiveProject,
  archiveTask,
  getContent,
  getProject,
  getTeam,
  listDocuments,
  listEvents,
  listMeetings,
  listProjects,
  listTasks,
  listTeams,
  saveDocument,
  saveEvent,
  saveMeeting,
  saveProject,
  saveTask,
  saveTeam,
  setProjectMember,
  setTaskStatus,
} from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
async function addMember(
  name: string,
  permission: "administrator" | "leadership" | "member" = "member",
) {
  const [p] = await db.insert(person).values({ kind: "member" }).returning();
  if (!p) throw Error("Fixture missing");
  await db.insert(member).values({ personId: p.id, displayName: name, orgPermission: permission });
  return p.id;
}
describe("workspace module persistence and authorization", () => {
  let admin: string;
  let lead: string;
  let contributor: string;
  let outsider: string;
  let teamId: string;
  let otherTeamId: string;
  let projectId: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Admin", "administrator");
    lead = await addMember("Lead");
    contributor = await addMember("Contributor");
    outsider = await addMember("Outsider");
    teamId = await saveTeam(admin, {
      name: "Development",
      slug: "development",
      description: "Build",
    });
    otherTeamId = await saveTeam(admin, {
      name: "Research",
      slug: "research",
      description: "Explore",
    });
    await db.insert(teamMembership).values([
      { memberId: lead, teamId, role: "lead" },
      { memberId: contributor, teamId, role: "member" },
    ]);
    projectId = await saveProject(lead, {
      name: "Real project",
      description: "Persisted",
      teamId,
      type: "development",
      status: "active",
      dueDate: "2026-11-20",
    });
  });
  const task = (projectId: string, assigneeId: string, meetingId = "") => ({
    projectId,
    assigneeId,
    meetingId,
    title: "Assigned task",
    description: "Real notes",
    dueDate: "2026-11-15",
    status: "todo",
    priority: "high",
  });
  const event = (teamId: string) => ({
    teamId,
    title: "Workshop",
    description: "Notes",
    location: "Campus",
    startsAt: "2026-11-15T14:00:00Z",
    endsAt: "2026-11-15T16:00:00Z",
  });
  it("keeps team and project read scopes independent, including aggregate inputs", async () => {
    expect((await listTeams(contributor)).map((row) => row.id)).toEqual([teamId]);
    expect(await listProjects(contributor)).toEqual([]);
    await expect(getProject(contributor, projectId)).rejects.toThrow();
    await expect(getTeam(outsider, teamId)).rejects.toThrow();
    await setProjectMember(lead, projectId, contributor, "contributor");
    expect((await listProjects(contributor)).map((row) => row.id)).toEqual([projectId]);
    expect(await listProjects(outsider)).toEqual([]);
    expect((await listProjects(admin)).length).toBe(1);
  });
  it("persists project/task creation, status, editing, assignments and archival", async () => {
    await setProjectMember(lead, projectId, contributor, "contributor");
    const id = await saveTask(lead, task(projectId, contributor));
    expect((await listAssignedTasks(contributor))[0]?.description).toBe("Real notes");
    await setTaskStatus(contributor, id, "done");
    expect((await listTasks(lead))[0]?.status).toBe("done");
    await saveTask(lead, { ...task(projectId, contributor), title: "Edited task" }, id);
    expect((await listTasks(contributor))[0]?.title).toBe("Edited task");
    await archiveTask(lead, id);
    expect(await listTasks(contributor)).toEqual([]);
    await archiveProject(lead, projectId);
    expect(await listProjects(lead)).toEqual([]);
    await expect(saveTask(lead, task(projectId, lead))).rejects.toThrow();
  });
  it("rechecks live roles, rejects spoofed project IDs and clears revoked assignments", async () => {
    await setProjectMember(lead, projectId, contributor, "contributor");
    const id = await saveTask(lead, task(projectId, contributor));
    await expect(setTaskStatus(outsider, id, "done")).rejects.toThrow();
    await expect(saveTask(lead, task(projectId, outsider))).rejects.toThrow();
    const otherProject = await saveProject(admin, {
      name: "Other",
      description: "",
      teamId: otherTeamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    await expect(saveTask(admin, task(otherProject, ""), id)).rejects.toThrow();
    await setProjectMember(lead, projectId, contributor, "none");
    expect(await listTasks(contributor)).toEqual([]);
    expect((await listTasks(lead))[0]?.assigneeId).toBeNull();
    await expect(setTaskStatus(contributor, id, "done")).rejects.toThrow();
    await expect(setProjectMember(lead, projectId, lead, "none")).rejects.toThrow(
      "another project lead",
    );
  });
  it("gives team members scoped reads while restricting creation, updates and reparenting", async () => {
    const id = await saveEvent(lead, event(teamId));
    expect((await listEvents(contributor)).length).toBe(1);
    expect(await listEvents(outsider)).toEqual([]);
    await expect(getContent(outsider, "event", id)).rejects.toThrow();
    await expect(saveEvent(contributor, event(teamId))).rejects.toThrow();
    await expect(
      saveEvent(contributor, { ...event(teamId), title: "Hijack" }, id),
    ).rejects.toThrow();
    await expect(saveEvent(admin, event(otherTeamId), id)).rejects.toThrow();
    await saveEvent(lead, { ...event(teamId), title: "Updated workshop" }, id);
    const read = await getContent(contributor, "event", id);
    expect(read.record.title).toBe("Updated workshop");
    expect(read.canEdit).toBe(false);
    await db.delete(teamMembership).where(eq(teamMembership.memberId, lead));
    await expect(saveEvent(lead, event(teamId), id)).rejects.toThrow();
    await archiveContent(admin, "event", id);
    expect(await listEvents(admin)).toEqual([]);
    expect((await getContent(admin, "event", id)).canEdit).toBe(false);
  });
  it("persists meeting notes, decisions and action items without leaking cross-team links", async () => {
    await setProjectMember(lead, projectId, contributor, "contributor");
    const meetingId = await saveMeeting(lead, {
      teamId,
      title: "Planning",
      notes: "Stored notes",
      heldAt: "2026-11-14T15:00:00Z",
    });
    const decisionId = await saveDecision(lead, {
      meetingId,
      title: "Proceed",
      rationale: "Agreed rationale",
    });
    await saveDecision(
      lead,
      { meetingId, title: "Proceed carefully", rationale: "Updated rationale" },
      decisionId,
    );
    await saveTask(lead, task(projectId, contributor, meetingId));
    expect((await listDecisions(contributor))[0]?.record.title).toBe("Proceed carefully");
    expect((await listTasks(contributor))[0]?.meetingId).toBe(meetingId);
    expect(await listDecisions(outsider)).toEqual([]);
    await expect(
      saveDecision(contributor, { meetingId, title: "No", rationale: "" }),
    ).rejects.toThrow();
    const privateMeeting = await saveMeeting(admin, {
      teamId: otherTeamId,
      title: "Private",
      notes: "Private",
      heldAt: "2026-11-14T16:00:00Z",
    });
    await expect(saveTask(lead, task(projectId, lead, privateMeeting))).rejects.toThrow();
    await archiveDecision(lead, decisionId);
    expect(await listDecisions(contributor)).toEqual([]);
    await archiveContent(lead, "meeting", meetingId);
    expect(await listMeetings(contributor)).toEqual([]);
  });
  it("validates external documents and dates and preserves database time-order constraints", async () => {
    await expect(
      saveDocument(lead, {
        teamId,
        title: "Bad",
        description: "",
        kind: "spec",
        url: "javascript:alert(1)",
      }),
    ).rejects.toThrow();
    const id = await saveDocument(lead, {
      teamId,
      title: "Spec",
      description: "Actual resource",
      kind: "spec",
      url: "https://example.com/spec",
    });
    await saveDocument(
      lead,
      {
        teamId,
        title: "Edited spec",
        description: "",
        kind: "brief",
        url: "https://example.com/brief",
      },
      id,
    );
    expect((await listDocuments(contributor))[0]?.record.title).toBe("Edited spec");
    expect(await listDocuments(outsider)).toEqual([]);
    await expect(
      saveEvent(lead, { ...event(teamId), endsAt: "2026-11-14T16:00:00Z" }),
    ).rejects.toThrow();
    await expect(
      saveTask(lead, { ...task(projectId, lead), dueDate: "2026-02-31" }),
    ).rejects.toThrow();
    await expect(
      db.insert(workspaceEvent).values({
        teamId,
        title: "Invalid",
        createdBy: lead,
        startsAt: new Date("2026-11-15T14:00Z"),
        endsAt: new Date("2026-11-14T14:00Z"),
      }),
    ).rejects.toThrow();
    await archiveContent(lead, "document", id);
    expect(await listDocuments(contributor)).toEqual([]);
  });
  it("restricts task approvals to project managers and pending reviews", async () => {
    await setProjectMember(lead, projectId, contributor, "contributor");
    const id = await saveTask(lead, { ...task(projectId, contributor), status: "in_review" });
    await expect(approveTask(contributor, id)).rejects.toThrow();
    await expect(approveTask(outsider, id)).rejects.toThrow();
    await approveTask(lead, id);
    expect((await listTasks(contributor))[0]?.status).toBe("done");
    await expect(approveTask(lead, id)).rejects.toThrow();
  });

  it("does not let ordinary members create teams/projects or archived principals write", async () => {
    await expect(saveTeam(lead, { name: "No", description: "", slug: "no" })).rejects.toThrow();
    await expect(
      saveProject(contributor, {
        name: "No",
        description: "",
        teamId,
        type: "development",
        status: "active",
        dueDate: "",
      }),
    ).rejects.toThrow();
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, lead));
    await expect(saveTask(lead, task(projectId, lead))).rejects.toThrow();
    await expect(listTeams(lead)).rejects.toThrow();
  });
  it("keeps unrelated existing membership and CRM tables untouched by project writes", async () => {
    await saveTeam(
      admin,
      { name: "Development team", slug: "development", description: "Updated focus" },
      teamId,
    );
    await expect(
      saveTeam(
        admin,
        { name: "Development team", slug: "new-security-key", description: "" },
        teamId,
      ),
    ).rejects.toThrow();
    const before = await db.select().from(teamMembership);
    await saveTask(lead, task(projectId, lead));
    await setProjectMember(lead, projectId, contributor, "viewer");
    expect(await db.select().from(teamMembership)).toEqual(before);
    const [assignment] = await db
      .select()
      .from(projectMembership)
      .where(eq(projectMembership.memberId, contributor));
    expect(assignment?.role).toBe("viewer");
    expect((await db.select().from(projectTask)).length).toBe(1);
    expect((await db.select().from(project)).length).toBe(1);
  });
});
