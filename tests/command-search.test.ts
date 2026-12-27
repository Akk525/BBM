import { POST } from "@/app/api/search/route";
import { filterDestinations, moveIndex } from "@/app/components/command-model";
import { db } from "@/db/client";
import { member, person } from "@/db/schema";
import { OPERATIONS_TEAM_SLUG } from "@/lib/authz/board";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { createOpportunity, createOrganization } from "@/lib/crm/service";
import { saveBoardMeeting } from "@/lib/meetings/service";
import { searchWorkspace } from "@/lib/workspace/command-search";
import { saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const auth = vi.hoisted(() => ({ actor: "" as string | null }));
vi.mock("@/lib/authz/guards", async (original) => ({
  ...(await original<typeof import("@/lib/authz/guards")>()),
  requireApiPrincipal: async () =>
    auth.actor
      ? { principal: { memberId: auth.actor, orgPermission: "member" } }
      : { response: Response.json({ code: "unauthorized" }, { status: 401 }) },
}));

function postSearch(q: string, origin = "https://bum.example.com") {
  return POST(
    new Request("https://bum.example.com/api/search", {
      method: "POST",
      headers: { origin, host: "bum.example.com", "content-type": "application/json" },
      body: JSON.stringify({ q }),
    }),
  );
}

async function addMember(name: string, permission: "administrator" | "leadership" | "member") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("fixture");
  await db
    .insert(member)
    .values({ personId: created.id, displayName: name, orgPermission: permission });
  return created.id;
}

describe("command search", () => {
  let admin: string;
  let plain: string;
  let operator: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic Zephyr admin", "administrator");
    plain = await addMember("Synthetic Zephyr plain", "member");
    operator = await addMember("Synthetic operator", "member");
    const operations = await saveTeam(admin, {
      name: "Operations / Partnerships",
      slug: OPERATIONS_TEAM_SLUG,
      description: "",
    });
    await setTeamAccess(admin, operator, operations, "lead");
    const projectId = await saveProject(admin, {
      name: "Zephyr hidden project",
      description: "",
      teamId: operations,
      type: "operations",
      status: "active",
      dueDate: "",
    });
    await setProjectMember(admin, projectId, operator, "contributor");
    await saveBoardMeeting(admin, {
      title: "Zephyr board secret",
      heldAt: new Date().toISOString(),
      agenda: "",
      notes: "",
      status: "held",
      minutesUrl: "",
      minutesSectionUrl: "",
    });
    const organizationId = await createOrganization(operator, {
      name: "Zephyr Labs",
      description: "",
      website: null,
    });
    await createOpportunity(operator, organizationId, {
      title: "Zephyr sponsorship",
      description: "",
      kind: "sponsorship",
      nextFollowUp: null,
    });
  });

  it("returns only records the actor can read", async () => {
    const plainKinds = (await searchWorkspace(plain, "zephyr")).map((entry) => entry.kind);
    expect(plainKinds).toEqual(["person", "person"]);
    const operatorResults = await searchWorkspace(operator, "zephyr");
    expect(operatorResults.map((entry) => entry.label)).toEqual(
      expect.arrayContaining([
        "Zephyr hidden project",
        "Zephyr board secret",
        "Zephyr Labs",
        "Zephyr sponsorship",
      ]),
    );
  });

  it("ignores queries shorter than two characters and links each result to its record", async () => {
    expect(await searchWorkspace(operator, " z ")).toEqual([]);
    for (const entry of await searchWorkspace(operator, "zephyr")) {
      expect(entry.href).toMatch(
        /^\/(people|projects|meetings|crm|crm\/opportunities)\/[0-9a-f-]{36}$/,
      );
    }
  });

  it("serves search over an authenticated, origin-checked POST", async () => {
    auth.actor = null;
    expect((await postSearch("zephyr")).status).toBe(401);
    auth.actor = plain;
    const allowed = await postSearch("zephyr");
    expect(allowed.status).toBe(200);
    const body = (await allowed.json()) as { results: { label: string }[] };
    expect(body.results.map((entry) => entry.label)).not.toContain("Zephyr board secret");
  });

  it("rejects a search POST whose origin does not match the host", async () => {
    auth.actor = plain;
    const response = await postSearch("zephyr", "http://evil.example");
    expect(response.status).toBe(403);
    expect(await response.json()).toEqual({ code: "origin_mismatch" });
  });

  it("filters destinations and wraps keyboard movement", () => {
    const destinations = [
      { label: "Home", href: "/" },
      { label: "People", href: "/people" },
      { label: "Projects", href: "/projects" },
    ];
    expect(filterDestinations(destinations, "p").map((entry) => entry.href)).toEqual([
      "/people",
      "/projects",
    ]);
    expect(filterDestinations(destinations, "")).toEqual(destinations);
    expect(moveIndex(0, -1, 3)).toBe(2);
    expect(moveIndex(2, 1, 3)).toBe(0);
    expect(moveIndex(0, 1, 0)).toBe(0);
  });
});
