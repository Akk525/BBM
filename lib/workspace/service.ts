import { db } from "@/db/client";
import {
  member,
  project,
  projectMembership,
  projectTask,
  team,
  teamMembership,
  workspaceDecision,
  workspaceDocument,
  workspaceEvent,
  workspaceMeeting,
} from "@/db/schema";
import {
  type PolicyTransaction,
  type Principal,
  authorizeProjectMutation,
  canCreateProject,
  canEditProject,
  canEditProjectTasks,
  canReadTeam,
  getProjectRole,
  getTeamRole,
  resolvePrincipal,
  scopeReadableProjects,
} from "@/lib/authz/policy";
import { and, asc, desc, eq, exists, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import {
  decisionInput,
  documentInput,
  eventInput,
  meetingInput,
  projectInput,
  taskInput,
  teamInput,
} from "./validation";

function required<T>(value: T | undefined): T {
  if (!value) throw new WorkspaceAccessError();
  return value;
}
export class WorkspaceAccessError extends Error {
  constructor() {
    super("This record is unavailable or you do not have permission to change it.");
  }
}
async function principalFor(id: string, database: typeof db | PolicyTransaction = db) {
  const principal = await resolvePrincipal(id, database);
  if (!principal) throw new WorkspaceAccessError();
  return principal;
}
export function readableTeamScope(
  principal: Principal,
  teamId:
    | typeof team.id
    | typeof workspaceEvent.teamId
    | typeof workspaceMeeting.teamId
    | typeof workspaceDocument.teamId,
) {
  if (principal.orgPermission !== "member") return sql`true`;
  return exists(
    db
      .select({ id: teamMembership.teamId })
      .from(teamMembership)
      .where(
        and(eq(teamMembership.teamId, teamId), eq(teamMembership.memberId, principal.memberId)),
      ),
  );
}
export async function listTeams(memberId: string) {
  const p = await principalFor(memberId);
  return db.select().from(team).where(readableTeamScope(p, team.id)).orderBy(asc(team.name));
}
export async function getTeam(memberId: string, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const [record] = await db
    .select()
    .from(team)
    .where(and(eq(team.id, id), readableTeamScope(p, team.id)));
  if (!record) throw new WorkspaceAccessError();
  const people = await db
    .select({
      id: member.personId,
      name: member.displayName,
      role: teamMembership.role,
      joinedAt: teamMembership.joinedAt,
    })
    .from(teamMembership)
    .innerJoin(member, eq(member.personId, teamMembership.memberId))
    .where(and(eq(teamMembership.teamId, id), isNull(member.archivedAt)))
    .orderBy(asc(member.displayName));
  return { record, people };
}
export async function saveTeam(memberId: string, input: unknown, id?: string) {
  const data = teamInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const p = await principalFor(memberId, tx);
    if (p.orgPermission !== "administrator") throw new WorkspaceAccessError();
    if (id) {
      const [existing] = await tx.select().from(team).where(eq(team.id, id));
      if (!existing || existing.slug !== data.slug) throw new WorkspaceAccessError();
      const [row] = await tx.update(team).set(data).where(eq(team.id, id)).returning();
      if (!row) throw new WorkspaceAccessError();
      return required(row).id;
    }
    const [row] = await tx.insert(team).values(data).returning();
    return required(row).id;
  });
}
export async function listProjects(memberId: string) {
  const p = await principalFor(memberId);
  const rows = await db
    .select({ project, teamName: team.name, role: projectMembership.role })
    .from(project)
    .leftJoin(team, eq(team.id, project.teamId))
    .leftJoin(
      projectMembership,
      and(eq(projectMembership.projectId, project.id), eq(projectMembership.memberId, memberId)),
    )
    .where(and(scopeReadableProjects(p), isNull(project.archivedAt)))
    .orderBy(asc(project.name));
  const leads = await db
    .select({ projectId: project.id, name: member.displayName })
    .from(projectMembership)
    .innerJoin(project, eq(project.id, projectMembership.projectId))
    .innerJoin(member, eq(member.personId, projectMembership.memberId))
    .where(
      and(
        scopeReadableProjects(p),
        isNull(project.archivedAt),
        isNull(member.archivedAt),
        eq(projectMembership.role, "lead"),
      ),
    )
    .orderBy(asc(member.displayName));
  return rows.map((row) => ({
    ...row.project,
    leads: leads
      .filter((lead) => lead.projectId === row.project.id)
      .map((lead) => lead.name)
      .join(", "),
    teamName: row.teamName,
    role: row.role,
    canEdit: canEditProject(p, row.role),
    canEditTasks: canEditProjectTasks(p, row.role),
  }));
}
export async function getProject(memberId: string, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const [record] = await db
    .select()
    .from(project)
    .where(and(eq(project.id, id), scopeReadableProjects(p)));
  if (!record) throw new WorkspaceAccessError();
  const role = await getProjectRole(memberId, id);
  const people = await db
    .select({ id: member.personId, name: member.displayName, role: projectMembership.role })
    .from(projectMembership)
    .innerJoin(member, eq(member.personId, projectMembership.memberId))
    .where(and(eq(projectMembership.projectId, id), isNull(member.archivedAt)))
    .orderBy(asc(member.displayName));
  const tasks = await listTasks(memberId, { projectId: id });
  const canEdit = !record.archivedAt && canEditProject(p, role);
  const candidates = canEdit
    ? await db
        .select({ id: member.personId, name: member.displayName })
        .from(member)
        .where(
          and(
            isNull(member.archivedAt),
            record.teamId
              ? exists(
                  db
                    .select({ id: teamMembership.memberId })
                    .from(teamMembership)
                    .where(
                      and(
                        eq(teamMembership.teamId, record.teamId),
                        eq(teamMembership.memberId, member.personId),
                      ),
                    ),
                )
              : sql`true`,
          ),
        )
        .orderBy(asc(member.displayName))
    : [];
  return {
    record,
    people,
    tasks,
    canEdit,
    canEditTasks: !record.archivedAt && canEditProjectTasks(p, role),
    candidates,
  };
}
export async function saveProject(memberId: string, input: unknown, id?: string) {
  const data = projectInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const p = await principalFor(memberId, tx);
    if (id) {
      if (!(await authorizeProjectMutation(tx, memberId, id, "edit_project")))
        throw new WorkspaceAccessError();
      const [old] = await tx.select().from(project).where(eq(project.id, id));
      if (!old || old.teamId !== data.teamId) throw new WorkspaceAccessError();
      await tx
        .update(project)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(project.id, id));
      return id;
    }
    if (!data.teamId) throw new Error("Choose a team for the project.");
    const [targetTeam] = await tx
      .select({ id: team.id })
      .from(team)
      .where(eq(team.id, data.teamId));
    if (!targetTeam || !canCreateProject(p, await getTeamRole(memberId, data.teamId, tx)))
      throw new WorkspaceAccessError();
    const [created] = await tx.insert(project).values(data).returning();
    await tx
      .insert(projectMembership)
      .values({ projectId: required(created).id, memberId, role: "lead" });
    return required(created).id;
  });
}
export async function setProjectMember(
  memberId: string,
  projectId: string,
  targetId: string,
  role: "lead" | "contributor" | "viewer" | "none",
) {
  z.string().uuid().parse(projectId);
  z.string().uuid().parse(targetId);
  z.enum(["lead", "contributor", "viewer", "none"]).parse(role);
  return db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, memberId, projectId, "manage_members")))
      throw new WorkspaceAccessError();
    const [record] = await tx.select().from(project).where(eq(project.id, projectId)).for("update");
    if (!record) throw new WorkspaceAccessError();
    const target = await principalFor(targetId, tx);
    const [existing] = await tx
      .select()
      .from(projectMembership)
      .where(
        and(eq(projectMembership.projectId, projectId), eq(projectMembership.memberId, targetId)),
      );
    if (!existing && record.teamId && !(await getTeamRole(target.memberId, record.teamId, tx)))
      throw new WorkspaceAccessError();
    if (existing?.role === "lead" && role !== "lead") {
      const leads = await tx
        .select()
        .from(projectMembership)
        .where(and(eq(projectMembership.projectId, projectId), eq(projectMembership.role, "lead")));
      if (leads.length <= 1)
        throw new Error("Assign another project lead before removing the last lead.");
    }
    if (role === "none") {
      await tx
        .delete(projectMembership)
        .where(
          and(eq(projectMembership.projectId, projectId), eq(projectMembership.memberId, targetId)),
        );
      await tx
        .update(projectTask)
        .set({ assigneeId: null, updatedAt: new Date() })
        .where(and(eq(projectTask.projectId, projectId), eq(projectTask.assigneeId, targetId)));
    } else
      await tx
        .insert(projectMembership)
        .values({ projectId, memberId: targetId, role })
        .onConflictDoUpdate({
          target: [projectMembership.projectId, projectMembership.memberId],
          set: { role },
        });
  });
}
export async function archiveProject(memberId: string, id: string) {
  z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, memberId, id, "edit_project")))
      throw new WorkspaceAccessError();
    await tx
      .update(project)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(project.id, id));
  });
}
export async function listTasks(
  memberId: string,
  filters: { assigned?: boolean; projectId?: string } = {},
) {
  const p = await principalFor(memberId);
  return db
    .select({
      task: projectTask,
      projectName: project.name,
      assigneeName: member.displayName,
      projectRole: projectMembership.role,
    })
    .from(projectTask)
    .innerJoin(project, eq(project.id, projectTask.projectId))
    .leftJoin(member, eq(member.personId, projectTask.assigneeId))
    .leftJoin(
      projectMembership,
      and(eq(projectMembership.projectId, project.id), eq(projectMembership.memberId, memberId)),
    )
    .where(
      and(
        scopeReadableProjects(p),
        isNull(project.archivedAt),
        isNull(projectTask.archivedAt),
        filters.assigned ? eq(projectTask.assigneeId, memberId) : undefined,
        filters.projectId ? eq(project.id, filters.projectId) : undefined,
      ),
    )
    .orderBy(sql`${projectTask.dueDate} NULLS LAST`, asc(projectTask.title))
    .then((rows) =>
      rows.map((row) => ({
        ...row.task,
        projectName: row.projectName,
        assigneeName: row.assigneeName,
        canEdit: canEditProjectTasks(p, row.projectRole),
      })),
    );
}
export async function saveTask(memberId: string, input: unknown, id?: string) {
  const data = taskInput.parse(input);
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    if (!(await authorizeProjectMutation(tx, memberId, data.projectId, "edit_tasks")))
      throw new WorkspaceAccessError();
    if (id) {
      const [old] = await tx
        .select()
        .from(projectTask)
        .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)));
      if (!old || old.projectId !== data.projectId) throw new WorkspaceAccessError();
    }
    if (data.assigneeId) {
      await principalFor(data.assigneeId, tx);
      const role = await getProjectRole(data.assigneeId, data.projectId, tx);
      if (!role) throw new Error("Assign tasks only to current project members.");
    }
    if (data.meetingId) {
      const p = await principalFor(memberId, tx);
      const [meeting] = await tx
        .select()
        .from(workspaceMeeting)
        .where(and(eq(workspaceMeeting.id, data.meetingId), isNull(workspaceMeeting.archivedAt)));
      if (!meeting || !canReadTeam(p, await getTeamRole(memberId, meeting.teamId, tx)))
        throw new WorkspaceAccessError();
    }
    if (id) {
      await tx
        .update(projectTask)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(projectTask.id, id));
      return id;
    }
    const [created] = await tx
      .insert(projectTask)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(created).id;
  });
}
export async function setTaskStatus(memberId: string, id: string, status: string) {
  z.string().uuid().parse(id);
  const parsed = z.enum(["todo", "in_progress", "in_review", "done"]).parse(status);
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(projectTask)
      .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)));
    if (!target || !(await authorizeProjectMutation(tx, memberId, target.projectId, "edit_tasks")))
      throw new WorkspaceAccessError();
    await tx
      .update(projectTask)
      .set({ status: parsed, updatedAt: new Date() })
      .where(eq(projectTask.id, id));
  });
}
export async function archiveTask(memberId: string, id: string) {
  z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const [target] = await tx
      .select()
      .from(projectTask)
      .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)));
    if (!target || !(await authorizeProjectMutation(tx, memberId, target.projectId, "edit_tasks")))
      throw new WorkspaceAccessError();
    await tx
      .update(projectTask)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(projectTask.id, id));
  });
}
export const contentTables = {
  event: workspaceEvent,
  meeting: workspaceMeeting,
  document: workspaceDocument,
};
export type ContentKind = keyof typeof contentTables;
export async function canCreateTeamContent(memberId: string, teamId: string) {
  const p = await principalFor(memberId);
  return p.orgPermission !== "member" || (await getTeamRole(memberId, teamId)) === "lead";
}
export async function canEditTeamContent(
  memberId: string,
  record: { teamId: string; createdBy: string; archivedAt: Date | null },
) {
  const p = await principalFor(memberId);
  const role = await getTeamRole(memberId, record.teamId);
  return (
    !record.archivedAt &&
    canReadTeam(p, role) &&
    (p.orgPermission === "administrator" || record.createdBy === memberId || role === "lead")
  );
}
export async function listEvents(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceEvent, teamName: team.name })
    .from(workspaceEvent)
    .innerJoin(team, eq(team.id, workspaceEvent.teamId))
    .where(and(readableTeamScope(p, workspaceEvent.teamId), isNull(workspaceEvent.archivedAt)))
    .orderBy(asc(workspaceEvent.startsAt));
}
export async function listMeetings(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceMeeting, teamName: team.name })
    .from(workspaceMeeting)
    .innerJoin(team, eq(team.id, workspaceMeeting.teamId))
    .where(and(readableTeamScope(p, workspaceMeeting.teamId), isNull(workspaceMeeting.archivedAt)))
    .orderBy(desc(workspaceMeeting.heldAt));
}
export async function listDocuments(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({ record: workspaceDocument, teamName: team.name, ownerName: member.displayName })
    .from(workspaceDocument)
    .innerJoin(team, eq(team.id, workspaceDocument.teamId))
    .innerJoin(member, eq(member.personId, workspaceDocument.createdBy))
    .where(
      and(readableTeamScope(p, workspaceDocument.teamId), isNull(workspaceDocument.archivedAt)),
    )
    .orderBy(desc(workspaceDocument.updatedAt));
}
export async function getContent(memberId: string, kind: ContentKind, id: string) {
  z.string().uuid().parse(id);
  const p = await principalFor(memberId);
  const table = contentTables[kind];
  const [record] = await db
    .select({
      id: table.id,
      teamId: table.teamId,
      createdBy: table.createdBy,
      archivedAt: table.archivedAt,
    })
    .from(table)
    .where(and(eq(table.id, id), readableTeamScope(p, table.teamId)));
  if (!record) throw new WorkspaceAccessError();
  const [teamRecord] = await db
    .select({ name: team.name })
    .from(team)
    .where(eq(team.id, record.teamId));
  const [owner] = await db
    .select({ name: member.displayName })
    .from(member)
    .where(eq(member.personId, record.createdBy));
  const canEdit = await canEditTeamContent(memberId, record);
  if (kind === "event") {
    const [data] = await db.select().from(workspaceEvent).where(eq(workspaceEvent.id, id));
    return {
      kind,
      record: required(data),
      teamName: teamRecord?.name ?? "Team unavailable",
      ownerName: owner?.name,
      canEdit,
    } as const;
  }
  if (kind === "meeting") {
    const [data] = await db.select().from(workspaceMeeting).where(eq(workspaceMeeting.id, id));
    return {
      kind,
      record: required(data),
      teamName: teamRecord?.name ?? "Team unavailable",
      ownerName: owner?.name,
      canEdit,
    } as const;
  }
  const [data] = await db.select().from(workspaceDocument).where(eq(workspaceDocument.id, id));
  return {
    kind: "document",
    record: required(data),
    teamName: teamRecord?.name ?? "Team unavailable",
    ownerName: owner?.name,
    canEdit,
  } as const;
}
async function withContentWrite<T>(
  memberId: string,
  kind: ContentKind,
  teamId: string,
  id: string | undefined,
  write: (tx: PolicyTransaction) => Promise<T>,
) {
  if (id) z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const p = await principalFor(memberId, tx);
    const role = await getTeamRole(memberId, teamId, tx);
    if (!canReadTeam(p, role)) throw new WorkspaceAccessError();
    const [targetTeam] = await tx.select({ id: team.id }).from(team).where(eq(team.id, teamId));
    if (!targetTeam) throw new WorkspaceAccessError();
    if (id) {
      const table = contentTables[kind];
      const [record] = await tx
        .select({ teamId: table.teamId, createdBy: table.createdBy })
        .from(table)
        .where(and(eq(table.id, id), isNull(table.archivedAt)));
      if (
        !record ||
        record.teamId !== teamId ||
        !(p.orgPermission === "administrator" || record.createdBy === memberId || role === "lead")
      )
        throw new WorkspaceAccessError();
    } else if (!(p.orgPermission !== "member" || role === "lead")) throw new WorkspaceAccessError();
    return write(tx);
  });
}
export async function saveEvent(memberId: string, input: unknown, id?: string) {
  const data = eventInput.parse(input);
  return withContentWrite(memberId, "event", data.teamId, id, async (tx) => {
    if (id) {
      await tx
        .update(workspaceEvent)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceEvent.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceEvent)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function saveMeeting(memberId: string, input: unknown, id?: string) {
  const data = meetingInput.parse(input);
  return withContentWrite(memberId, "meeting", data.teamId, id, async (tx) => {
    if (id) {
      await tx
        .update(workspaceMeeting)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceMeeting.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceMeeting)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function saveDocument(memberId: string, input: unknown, id?: string) {
  const data = documentInput.parse(input);
  return withContentWrite(memberId, "document", data.teamId, id, async (tx) => {
    if (id) {
      await tx
        .update(workspaceDocument)
        .set({ ...data, updatedAt: new Date() })
        .where(eq(workspaceDocument.id, id));
      return id;
    }
    const [row] = await tx
      .insert(workspaceDocument)
      .values({ ...data, createdBy: memberId })
      .returning();
    return required(row).id;
  });
}
export async function archiveContent(memberId: string, kind: ContentKind, id: string) {
  const content = await getContent(memberId, kind, id);
  return withContentWrite(memberId, kind, content.record.teamId, id, async (tx) => {
    await tx
      .update(contentTables[kind])
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(contentTables[kind].id, id));
  });
}
export async function listDecisions(memberId: string) {
  const p = await principalFor(memberId);
  return db
    .select({
      record: workspaceDecision,
      meetingTitle: workspaceMeeting.title,
      teamId: workspaceMeeting.teamId,
      teamName: team.name,
    })
    .from(workspaceDecision)
    .innerJoin(workspaceMeeting, eq(workspaceMeeting.id, workspaceDecision.meetingId))
    .innerJoin(team, eq(team.id, workspaceMeeting.teamId))
    .where(
      and(
        readableTeamScope(p, workspaceMeeting.teamId),
        isNull(workspaceMeeting.archivedAt),
        isNull(workspaceDecision.archivedAt),
      ),
    )
    .orderBy(desc(workspaceDecision.createdAt));
}
export async function saveDecision(memberId: string, input: unknown, id?: string) {
  const data = decisionInput.parse(input);
  const meeting = await getContent(memberId, "meeting", data.meetingId);
  return withContentWrite(
    memberId,
    "meeting",
    meeting.record.teamId,
    data.meetingId,
    async (tx) => {
      if (id) {
        z.string().uuid().parse(id);
        const [old] = await tx
          .select()
          .from(workspaceDecision)
          .where(
            and(
              eq(workspaceDecision.id, id),
              eq(workspaceDecision.meetingId, data.meetingId),
              isNull(workspaceDecision.archivedAt),
            ),
          );
        if (!old) throw new WorkspaceAccessError();
        await tx
          .update(workspaceDecision)
          .set({ ...data, updatedAt: new Date() })
          .where(eq(workspaceDecision.id, id));
        return id;
      }
      const [row] = await tx
        .insert(workspaceDecision)
        .values({ ...data, createdBy: memberId })
        .returning();
      return required(row).id;
    },
  );
}
export async function archiveDecision(memberId: string, id: string) {
  z.string().uuid().parse(id);
  const [row] = await db.select().from(workspaceDecision).where(eq(workspaceDecision.id, id));
  if (!row) throw new WorkspaceAccessError();
  const meeting = await getContent(memberId, "meeting", row.meetingId);
  return withContentWrite(memberId, "meeting", meeting.record.teamId, row.meetingId, async (tx) => {
    await tx
      .update(workspaceDecision)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(workspaceDecision.id, id));
  });
}

export async function listWritableTeams(memberId: string) {
  const teams = await listTeams(memberId);
  const allowed = await Promise.all(
    teams.map(async (team) => ({ team, write: await canCreateTeamContent(memberId, team.id) })),
  );
  return allowed.filter((item) => item.write).map((item) => item.team);
}

/** A task review is available only to the project’s managers, not every contributor. */
export async function approveTask(memberId: string, id: string) {
  z.string().uuid().parse(id);
  return db.transaction(async (tx) => {
    const [task] = await tx
      .select()
      .from(projectTask)
      .where(and(eq(projectTask.id, id), isNull(projectTask.archivedAt)))
      .for("update");
    if (
      !task ||
      task.status !== "in_review" ||
      !(await authorizeProjectMutation(tx, memberId, task.projectId, "edit_project"))
    )
      throw new WorkspaceAccessError();
    await tx
      .update(projectTask)
      .set({ status: "done", updatedAt: new Date() })
      .where(eq(projectTask.id, id));
  });
}
