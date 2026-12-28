import OpportunityPage from "@/app/deals/[opportunityId]/page";
import OrganizationPage from "@/app/organizations/[organizationId]/page";
import { projectRelationshipAction } from "@/app/project-relationship-actions";
import ProjectPage from "@/app/projects/[projectId]/page";
import { db } from "@/db/client";
import {
  activity,
  member,
  opportunity,
  organization,
  person,
  projectMembership,
  projectOpportunity,
  projectOrganization,
  teamMembership,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  archiveOpportunity,
  archiveOrganization,
  createOpportunity,
  createOrganization,
  listCrmActivity,
  listOpportunityActivity,
} from "@/lib/crm/service";
import { requireTestDatabaseUrl } from "@/lib/testing/database-safety";
import * as audit from "@/lib/workspace/audit";
import {
  changeProjectOrganizationType,
  getCrmRelatedProjects,
  getProjectRelationships,
  linkProjectOpportunity,
  linkProjectOrganization,
  unlinkProjectOpportunity,
  unlinkProjectOrganization,
} from "@/lib/workspace/project-crm";
import { saveProject, saveTeam, setProjectMember, setProjectTeam } from "@/lib/workspace/service";
import { and, eq } from "drizzle-orm";
import { Pool } from "pg";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ actor: "", origin: "https://bum.example.com" }));
vi.mock("@/lib/auth/session", () => ({
  getSession: async () => (auth.actor ? { memberId: auth.actor } : null),
}));
vi.mock("@/lib/authz/guards", () => ({
  requirePagePrincipal: async () => ({ memberId: auth.actor, orgPermission: "administrator" }),
}));
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "bum.example.com", origin: auth.origin }),
}));

async function identity(
  name: string,
  orgPermission: "administrator" | "leadership" | "member" = "member",
) {
  const [row] = await db.insert(person).values({ kind: "member" }).returning();
  if (!row) throw Error("fixture");
  await db.insert(member).values({ personId: row.id, displayName: name, orgPermission });
  return row.id;
}
describe("Slice 02 project CRM associations", () => {
  let admin: string;
  let manager: string;
  let developer: string;
  let reader: string;
  let operator: string;
  let leadership: string;
  let projectId: string;
  let secondProject: string;
  let organizationId: string;
  let opportunityId: string;
  let ops: string;
  let research: string;
  beforeEach(async () => {
    await resetDb();
    admin = await identity("Admin", "administrator");
    auth.actor = admin;
    auth.origin = "https://bum.example.com";
    manager = await identity("Dual manager");
    developer = await identity("Project-only lead");
    reader = await identity("CRM reader");
    operator = await identity("CRM-only lead");
    leadership = await identity("Leadership", "leadership");
    ops = await saveTeam(admin, {
      name: "Operations",
      slug: "operations-partnerships",
      description: "",
    });
    research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    for (const [id, role] of [
      [manager, "lead"],
      [reader, "member"],
      [operator, "lead"],
    ] as const)
      await setTeamAccess(admin, id, ops, role);
    const input = {
      name: "Restricted research project",
      teamId: research,
      description: "Private project details",
      type: "research",
      status: "active",
      dueDate: "",
    };
    projectId = await saveProject(admin, input);
    secondProject = await saveProject(admin, { ...input, name: "Other canonical project" });
    await setProjectMember(admin, projectId, manager, "lead");
    await setProjectMember(admin, projectId, developer, "lead");
    await setProjectMember(admin, projectId, reader, "viewer");
    organizationId = await createOrganization(admin, {
      name: "Restricted CRM organization",
      description: "Private CRM details",
      website: null,
    });
    opportunityId = await createOpportunity(admin, organizationId, {
      title: "Canonical opportunity",
      description: "No copied fields",
      notes: "Private negotiation",
      kind: "collaboration",
      nextFollowUp: "2026-12-05",
    });
  });
  it("supports many-to-many organizations, concurrent types and canonical opportunities without implicit partnership", async () => {
    const [before] = await db.select().from(opportunity).where(eq(opportunity.id, opportunityId));
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await linkProjectOpportunity(admin, secondProject, opportunityId);
    expect(await db.select().from(projectOrganization)).toEqual([]);
    expect(await db.select().from(opportunity)).toEqual([before]);
    await linkProjectOrganization(manager, projectId, organizationId, "partner");
    await linkProjectOrganization(manager, projectId, organizationId, "sponsor");
    await linkProjectOrganization(admin, secondProject, organizationId, "host");
    const other = await createOrganization(admin, {
      name: "Second organization",
      description: "",
      website: null,
    });
    await linkProjectOrganization(manager, projectId, other, "host");
    expect((await getProjectRelationships(manager, projectId))?.organizations).toHaveLength(3);
    expect(
      (await getCrmRelatedProjects(admin, "organization", organizationId)).organizations,
    ).toHaveLength(3);
    expect(
      (await getCrmRelatedProjects(admin, "opportunity", opportunityId)).opportunities,
    ).toHaveLength(2);
    await setProjectTeam(manager, projectId, ops, true);
    expect(
      await db
        .select()
        .from(projectMembership)
        .where(
          and(eq(projectMembership.projectId, projectId), eq(projectMembership.memberId, operator)),
        ),
    ).toEqual([]);
  });
  it("rejects duplicate associations and invalid keys/types at service and database boundaries", async () => {
    await linkProjectOrganization(manager, projectId, organizationId, "partner");
    await expect(
      linkProjectOrganization(manager, projectId, organizationId, "partner"),
    ).rejects.toThrow("already exists");
    await expect(
      db.insert(projectOrganization).values({
        projectId,
        organizationId,
        relationshipType: "partner",
        createdBy: admin,
        updatedBy: admin,
      }),
    ).rejects.toThrow();
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await expect(linkProjectOpportunity(manager, projectId, opportunityId)).rejects.toThrow(
      "already exists",
    );
    await expect(
      db.insert(projectOpportunity).values({ projectId, opportunityId, createdBy: admin }),
    ).rejects.toThrow();
    const missing = "72000000-0000-4000-8000-000000000099";
    for (const values of [
      { projectId: missing, opportunityId, createdBy: admin },
      { projectId, opportunityId: missing, createdBy: admin },
      { projectId, opportunityId, createdBy: missing },
    ])
      await expect(db.insert(projectOpportunity).values(values)).rejects.toThrow();
    await expect(
      db.insert(projectOrganization).values({
        projectId,
        organizationId: missing,
        relationshipType: "host",
        createdBy: admin,
        updatedBy: admin,
      }),
    ).rejects.toThrow();
    await expect(
      linkProjectOrganization(manager, projectId, organizationId, "customer" as "host"),
    ).rejects.toThrow();
  });
  it("updates one relationship type with provenance, rejects collisions/stale types, removes only links", async () => {
    await linkProjectOrganization(manager, projectId, organizationId, "partner");
    const [before] = await db.select().from(projectOrganization);
    await changeProjectOrganizationType(admin, projectId, organizationId, "partner", "host");
    expect((await db.select().from(projectOrganization))[0]).toMatchObject({
      createdBy: manager,
      updatedBy: admin,
      createdAt: before?.createdAt,
      relationshipType: "host",
    });
    await expect(
      changeProjectOrganizationType(manager, projectId, organizationId, "partner", "sponsor"),
    ).rejects.toThrow("changed");
    await linkProjectOrganization(manager, projectId, organizationId, "sponsor");
    await expect(
      changeProjectOrganizationType(manager, projectId, organizationId, "host", "sponsor"),
    ).rejects.toThrow("already exists");
    await unlinkProjectOrganization(manager, projectId, organizationId, "host");
    expect(await db.select().from(projectOrganization)).toHaveLength(1);
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await unlinkProjectOpportunity(manager, projectId, opportunityId);
    expect(await db.select().from(projectOpportunity)).toEqual([]);
    expect(await db.select().from(opportunity)).toHaveLength(1);
    expect(await db.select().from(organization)).toHaveLength(1);
  });
  it("requires BOTH project-management and CRM write authority for every mutation", async () => {
    await linkProjectOrganization(admin, projectId, organizationId, "partner");
    await linkProjectOpportunity(admin, projectId, opportunityId);
    for (const actor of [developer, reader, operator, leadership]) {
      await expect(
        linkProjectOrganization(actor, projectId, organizationId, "host"),
      ).rejects.toThrow();
      await expect(
        changeProjectOrganizationType(actor, projectId, organizationId, "partner", "host"),
      ).rejects.toThrow();
      await expect(
        unlinkProjectOrganization(actor, projectId, organizationId, "partner"),
      ).rejects.toThrow();
      await expect(linkProjectOpportunity(actor, secondProject, opportunityId)).rejects.toThrow();
      await expect(unlinkProjectOpportunity(actor, projectId, opportunityId)).rejects.toThrow();
    }
    // Leadership receives existing broad read authority, not project-management authority.
    expect((await getProjectRelationships(leadership, projectId))?.canManage).toBe(false);
    await setTeamAccess(admin, manager, ops, "member");
    await expect(unlinkProjectOpportunity(manager, projectId, opportunityId)).rejects.toThrow();
  });
  it("filters both traversal directions, choices, projections and feed history without leaking hidden records", async () => {
    await linkProjectOrganization(admin, projectId, organizationId, "sponsor");
    await linkProjectOpportunity(admin, projectId, opportunityId);
    await linkProjectOrganization(admin, secondProject, organizationId, "host");
    await linkProjectOpportunity(admin, secondProject, opportunityId);
    expect(await getProjectRelationships(developer, projectId)).toBeNull();
    await expect(getProjectRelationships(operator, projectId)).rejects.toThrow();
    const visible = await getProjectRelationships(reader, projectId);
    expect(visible).toMatchObject({
      canManage: false,
      organizationChoices: [],
      opportunityChoices: [],
    });
    expect(visible?.opportunities[0]).toMatchObject({
      stage: "prospect",
      ownerName: "Admin",
      nextFollowUp: "2026-12-05",
    });
    expect(JSON.stringify(visible)).not.toContain("Private negotiation");
    expect(await getCrmRelatedProjects(operator, "organization", organizationId)).toEqual({
      organizations: [],
      opportunities: [],
    });
    expect(
      (await getCrmRelatedProjects(reader, "organization", organizationId)).organizations.map(
        (row) => row.id,
      ),
    ).toEqual([projectId]);
    expect(
      (await getCrmRelatedProjects(reader, "opportunity", opportunityId)).opportunities.map(
        (row) => row.id,
      ),
    ).toEqual([projectId]);
    await expect(
      getCrmRelatedProjects(developer, "organization", organizationId),
    ).rejects.toThrow();
    const history = [
      ...(await listCrmActivity(operator, organizationId)),
      ...(await listOpportunityActivity(operator, opportunityId)),
    ];
    expect(JSON.stringify(history)).not.toContain(projectId);
    expect(JSON.stringify(history)).not.toContain(secondProject);
    expect(history.some((r) => r.verb.endsWith("linked"))).toBe(false);
  });
  it("immediately honors project/CRM revocations and archived actors on new requests", async () => {
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await setProjectMember(admin, projectId, manager, "contributor");
    await expect(unlinkProjectOpportunity(manager, projectId, opportunityId)).rejects.toThrow();
    await setProjectMember(admin, projectId, manager, "none");
    await expect(getProjectRelationships(manager, projectId)).rejects.toThrow();
    expect(
      (await getCrmRelatedProjects(manager, "opportunity", opportunityId)).opportunities,
    ).toEqual([]);
    await setProjectMember(admin, projectId, manager, "lead");
    await setTeamAccess(admin, manager, ops, null);
    expect(await getProjectRelationships(manager, projectId)).toBeNull();
    await expect(unlinkProjectOpportunity(manager, projectId, opportunityId)).rejects.toThrow();
    await setTeamAccess(admin, manager, ops, "lead");
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, manager));
    await expect(getProjectRelationships(manager, projectId)).rejects.toThrow();
    await expect(unlinkProjectOpportunity(manager, projectId, opportunityId)).rejects.toThrow();
  });
  it("retains archived associations for authorized history and permits unlinking, not new links", async () => {
    await linkProjectOrganization(manager, projectId, organizationId, "partner");
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await archiveOpportunity(admin, opportunityId);
    await archiveOrganization(admin, organizationId);
    const data = await getProjectRelationships(manager, projectId);
    expect(data?.organizations).toHaveLength(1);
    expect(data?.opportunityChoices).toEqual([]);
    expect(data?.organizationChoices).toEqual([]);
    await expect(
      linkProjectOrganization(manager, projectId, organizationId, "host"),
    ).rejects.toThrow("unavailable");
    await expect(linkProjectOpportunity(admin, secondProject, opportunityId)).rejects.toThrow(
      "unavailable",
    );
    await unlinkProjectOrganization(manager, projectId, organizationId, "partner");
    await unlinkProjectOpportunity(manager, projectId, opportunityId);
  });
  it("writes identifier-only audits transactionally and rolls back each mutation when auditing fails", async () => {
    await linkProjectOrganization(manager, projectId, organizationId, "partner");
    await linkProjectOpportunity(manager, projectId, opportunityId);
    await changeProjectOrganizationType(manager, projectId, organizationId, "partner", "host");
    const history = await db.select().from(activity);
    expect(history).toContainEqual(
      expect.objectContaining({
        actorId: manager,
        subjectType: "project",
        subjectId: projectId,
        organizationId: null,
        verb: "organization_relationship_changed",
        payload: expect.objectContaining({
          changes: {
            organizationId: { previous: organizationId, next: organizationId },
            relationshipType: { previous: "partner", next: "host" },
          },
        }),
      }),
    );
    const mutations = [
      () => linkProjectOrganization(manager, projectId, organizationId, "sponsor"),
      () => changeProjectOrganizationType(manager, projectId, organizationId, "host", "partner"),
      () => unlinkProjectOrganization(manager, projectId, organizationId, "host"),
      () => linkProjectOpportunity(admin, secondProject, opportunityId),
      () => unlinkProjectOpportunity(manager, projectId, opportunityId),
    ];
    for (const write of mutations) {
      const beforeOrganizations = await db.select().from(projectOrganization);
      const beforeOpportunities = await db.select().from(projectOpportunity);
      const fail = vi
        .spyOn(audit, "recordWorkspaceActivity")
        .mockRejectedValueOnce(Error("Audit failed"));
      try {
        await expect(write()).rejects.toThrow("Audit failed");
      } finally {
        fail.mockRestore();
      }
      expect(await db.select().from(projectOrganization)).toEqual(beforeOrganizations);
      expect(await db.select().from(projectOpportunity)).toEqual(beforeOpportunities);
      expect(await db.select().from(activity)).toEqual(history);
    }
  });
  it("renders authorized canonical links but no CRM names, IDs or controls for project-only users", async () => {
    await linkProjectOrganization(admin, projectId, organizationId, "sponsor");
    await linkProjectOpportunity(admin, projectId, opportunityId);
    const render = () => ProjectPage({ params: Promise.resolve({ projectId }) });
    auth.actor = developer;
    const restricted = renderToStaticMarkup(await render());
    expect(restricted).not.toContain(organizationId);
    expect(restricted).not.toContain(opportunityId);
    expect(restricted).not.toContain("Restricted CRM organization");
    expect(restricted).not.toContain("Link organization");
    auth.actor = reader;
    const readonly = renderToStaticMarkup(await render());
    expect(readonly).toContain(`/organizations/${organizationId}`);
    expect(readonly).toContain(`/deals/${opportunityId}`);
    expect(readonly).toContain("Sponsor");
    expect(readonly).not.toContain("Link organization");
    auth.actor = manager;
    expect(renderToStaticMarkup(await render())).toContain("Link organization");
    auth.actor = operator;
    const crm = renderToStaticMarkup(
      await OrganizationPage({
        params: Promise.resolve({ organizationId }),
        searchParams: Promise.resolve({ tab: "projects" }),
      }),
    );
    const opp = renderToStaticMarkup(
      await OpportunityPage({ params: Promise.resolve({ opportunityId }) }),
    );
    for (const html of [crm, opp]) {
      expect(html).not.toContain(projectId);
      expect(html).not.toContain("Restricted research project");
    }
    auth.actor = reader;
    expect(
      renderToStaticMarkup(
        await OrganizationPage({
          params: Promise.resolve({ organizationId }),
          searchParams: Promise.resolve({ tab: "projects" }),
        }),
      ),
    ).toContain(`/projects/${projectId}`);
  });
  it("guards the real server action against CSRF, missing sessions and stale cached authority", async () => {
    const form = () => {
      const data = new FormData();
      for (const [key, value] of Object.entries({
        operation: "link_organization",
        projectId,
        organizationId,
        relationshipType: "partner",
      }))
        data.set(key, value);
      return data;
    };
    auth.origin = "https://attacker.example.com";
    expect(await projectRelationshipAction({}, form())).toHaveProperty("error");
    auth.origin = "https://bum.example.com";
    auth.actor = "";
    expect(await projectRelationshipAction({}, form())).toHaveProperty("error");
    auth.actor = developer;
    expect(await projectRelationshipAction({}, form())).toHaveProperty("error");
    expect(await db.select().from(projectOrganization)).toEqual([]);
    auth.actor = manager;
    expect(await projectRelationshipAction({}, form())).toEqual({ success: true });
    expect(await projectRelationshipAction({}, form())).toEqual({
      error: "This organization relationship already exists.",
    });
  });
  it("rechecks CRM permission after a queued concurrent revocation", async () => {
    const pool = new Pool({
      connectionString: requireTestDatabaseUrl(process.env.TEST_DATABASE_URL),
    });
    const blocker = await pool.connect();
    let pending: Promise<unknown> | undefined;
    try {
      await blocker.query("BEGIN");
      await blocker.query("select person_id from member where person_id=$1 for update", [manager]);
      pending = linkProjectOrganization(manager, projectId, organizationId, "host").then(
        () => "unexpected",
        () => "denied",
      );
      let queued = false;
      for (let attempt = 0; attempt < 100; attempt++) {
        const { rows } = await pool.query(
          "select count(*)::int as n from pg_stat_activity where datname=current_database() and wait_event_type='Lock' and query like '%member%'",
        );
        if (rows[0]?.n > 0) {
          queued = true;
          break;
        }
        await new Promise((resolve) => setTimeout(resolve, 10));
      }
      expect(queued).toBe(true);
      await blocker.query("delete from team_membership where team_id=$1 and member_id=$2", [
        ops,
        manager,
      ]);
      await blocker.query("COMMIT");
      expect(await pending).toBe("denied");
      expect(await db.select().from(projectOrganization)).toEqual([]);
    } finally {
      await blocker.query("ROLLBACK");
      await pending;
      blocker.release();
      await pool.end();
    }
  }, 10000);
});
