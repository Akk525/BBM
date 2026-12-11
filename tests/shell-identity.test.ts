import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { OPERATIONS_TEAM_SLUG } from "@/lib/authz/board";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { archiveProject, saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { loadShellIdentity } from "@/lib/workspace/shell-identity";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

async function addMember(name: string, permission: "administrator" | "leadership" | "member") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("fixture");
  await db
    .insert(member)
    .values({ personId: created.id, displayName: name, orgPermission: permission });
  return created.id;
}

describe("shell identity", () => {
  let admin: string;
  let newcomer: string;
  let operator: string;
  let research: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic admin", "administrator");
    newcomer = await addMember("Synthetic newcomer", "member");
    operator = await addMember("Synthetic operator", "member");
    research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
    const operations = await saveTeam(admin, {
      name: "Operations / Partnerships",
      slug: OPERATIONS_TEAM_SLUG,
      description: "",
    });
    await setTeamAccess(admin, operator, operations, "member");
    await setTeamAccess(admin, operator, research, "lead");
  });

  it("gives a new member only member capabilities", async () => {
    expect(await loadShellIdentity(newcomer)).toEqual({
      name: "Synthetic newcomer",
      permission: "member",
      admin: false,
      crm: false,
      board: false,
      teams: [],
      projects: [],
    });
  });

  it("derives CRM and board access from Operations membership and lists verticals by name", async () => {
    const identity = await loadShellIdentity(operator);
    expect(identity).toMatchObject({ admin: false, crm: true, board: true });
    expect(identity?.teams.map((entry) => [entry.name, entry.role])).toEqual([
      ["Operations / Partnerships", "member"],
      ["Research", "lead"],
    ]);
  });

  it("lists only unarchived projects the member belongs to", async () => {
    const input = {
      description: "",
      teamId: research,
      type: "research",
      status: "active",
      dueDate: "",
    };
    const mine = await saveProject(admin, { ...input, name: "Synthetic mine" });
    const archived = await saveProject(admin, { ...input, name: "Synthetic archived" });
    await saveProject(admin, { ...input, name: "Synthetic other" });
    await setProjectMember(admin, mine, newcomer, "contributor");
    await setProjectMember(admin, archived, newcomer, "lead");
    await archiveProject(admin, archived);
    const identity = await loadShellIdentity(newcomer);
    expect(identity?.projects).toEqual([{ id: mine, name: "Synthetic mine", role: "contributor" }]);
  });

  it("returns null for archived or missing members and flags administrators", async () => {
    expect((await loadShellIdentity(admin))?.admin).toBe(true);
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, newcomer));
    expect(await loadShellIdentity(newcomer)).toBeNull();
    expect(await loadShellIdentity("00000000-0000-4000-8000-000000000099")).toBeNull();
  });
});
