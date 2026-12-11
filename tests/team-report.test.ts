import TeamReportError from "@/app/admin/access/report/error";
import TeamReportPage from "@/app/admin/access/report/page";
import { db } from "@/db/client";
import {
  member,
  person,
  team,
  teamMembership,
  teamMembershipPeriod,
  teamRolePeriod,
} from "@/db/schema";
import {
  TeamReportFilterError,
  getTeamMembershipReport,
  setTeamAccess,
} from "@/lib/authz/team-admin";
import { and, eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const mocks = vi.hoisted(() => ({ principal: vi.fn() }));
vi.mock("@/lib/authz/guards", () => ({ requirePagePrincipal: mocks.principal }));
vi.mock("next/navigation", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/navigation")>()),
  useRouter: () => ({ push: vi.fn() }),
}));

async function addMember(displayName: string, permission: "administrator" | "member" = "member") {
  const [created] = await db.insert(person).values({ kind: "member" }).returning();
  if (!created) throw new Error("Missing person fixture");
  await db.insert(member).values({ personId: created.id, displayName, orgPermission: permission });
  return created.id;
}

describe("Stage 2 membership report", () => {
  let admin: string;
  let avery: string;
  let blake: string;
  let development: string;
  let research: string;
  let empty: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic administrator", "administrator");
    avery = await addMember("Synthetic Avery");
    blake = await addMember("Synthetic Blake");
    const teams = await db
      .insert(team)
      .values([
        { name: "Development", slug: "development" },
        { name: "Research", slug: "research" },
        { name: "Empty team", slug: "empty-team" },
      ])
      .returning();
    development = teams[0]?.id ?? "";
    research = teams[1]?.id ?? "";
    empty = teams[2]?.id ?? "";
    await setTeamAccess(admin, avery, development, "member");
    await setTeamAccess(admin, avery, research, "lead");
    await setTeamAccess(admin, blake, research, "member");
    mocks.principal.mockResolvedValue({ memberId: admin, orgPermission: "administrator" });
  });

  it("queries persisted CREATE, READ, UPDATE and physical DELETE and changes the report", async () => {
    const target = await addMember("Synthetic Casey");
    const assignment = () =>
      db
        .select()
        .from(teamMembership)
        .where(and(eq(teamMembership.memberId, target), eq(teamMembership.teamId, research)));
    const report = () => getTeamMembershipReport(admin, { team: research, role: "lead" });
    expect(await assignment()).toEqual([]);
    expect((await report()).counts.assignments).toBe(1);
    await setTeamAccess(admin, target, research, "member");
    const [created] = await assignment();
    expect(created).toMatchObject({ memberId: target, teamId: research, role: "member" });
    await setTeamAccess(admin, target, research, "lead");
    expect(await assignment()).toMatchObject([{ role: "lead", joinedAt: created?.joinedAt }]);
    expect((await report()).counts).toEqual({ assignments: 2, members: 2, leads: 2 });
    await setTeamAccess(admin, target, research, null);
    expect(await assignment()).toEqual([]);
    expect((await report()).counts).toEqual({ assignments: 1, members: 1, leads: 1 });
    console.log(
      "Stage 2 CRUD evidence: Casey absent → member → lead → physically absent; Research leads 1 → 2 → 1.",
    );
  });

  it("filters by team, role and their combination with SQL aggregate counts", async () => {
    expect((await getTeamMembershipReport(admin)).counts).toEqual({
      assignments: 3,
      members: 2,
      leads: 1,
    });
    expect((await getTeamMembershipReport(admin, { team: research })).counts).toEqual({
      assignments: 2,
      members: 2,
      leads: 1,
    });
    expect((await getTeamMembershipReport(admin, { role: "member" })).counts).toEqual({
      assignments: 2,
      members: 2,
      leads: 0,
    });
    const combined = await getTeamMembershipReport(admin, { team: research, role: "lead" });
    expect(combined.rows).toMatchObject([{ memberId: avery, teamId: research, role: "lead" }]);
    expect(combined.counts).toEqual({ assignments: 1, members: 1, leads: 1 });
    expect(
      (await getTeamMembershipReport(admin, { team: development, role: "lead" })).counts,
    ).toEqual({ assignments: 0, members: 0, leads: 0 });
  });

  it("retrieves dropdown options from the database, including teams without assignments", async () => {
    const [newTeam] = await db
      .insert(team)
      .values({ name: "Synthetic new database team", slug: "new-db-team" })
      .returning();
    const report = await getTeamMembershipReport(admin, { role: "lead" });
    expect(report.teams).toHaveLength(4);
    expect(report.teams).toContainEqual({ id: newTeam?.id, name: "Synthetic new database team" });
    expect(report.teams.some((entry) => entry.id === empty)).toBe(true);
    const html = renderToStaticMarkup(
      await TeamReportPage({ searchParams: Promise.resolve({ role: "lead" }) }),
    );
    expect(html).toContain(`value="${newTeam?.id}"`);
    expect(html).toContain("Synthetic new database team");
    expect(html).toContain('aria-label="Assignments: 1"');
  });

  it("excludes archived members from rows and counts", async () => {
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, avery));
    const report = await getTeamMembershipReport(admin);
    expect(report.rows).toMatchObject([{ memberId: blake }]);
    expect(report.counts).toEqual({ assignments: 1, members: 1, leads: 0 });
  });

  it("handles no teams, repeated grants and repeated revocation without duplicate records", async () => {
    await setTeamAccess(admin, avery, development, "member");
    expect((await getTeamMembershipReport(admin)).counts.assignments).toBe(3);
    await setTeamAccess(admin, avery, development, null);
    await setTeamAccess(admin, avery, development, null);
    expect((await getTeamMembershipReport(admin)).counts.assignments).toBe(2);
    await expect(
      setTeamAccess(admin, blake, "00000000-0000-4000-8000-000000000099", "lead"),
    ).rejects.toMatchObject({ code: "not_found" });
    await db.delete(teamMembership);
    // Slice 05: durable history references verticals restrictively (verticals are permanent and no
    // application path deletes them). This fixture simulates an empty catalog, so clear it first.
    await db.delete(teamRolePeriod);
    await db.delete(teamMembershipPeriod);
    await db.delete(team);
    const report = await getTeamMembershipReport(admin);
    expect(report.teams).toEqual([]);
    expect(report.roles).toEqual(["lead", "member"]);
    expect(report.rows).toEqual([]);
    expect(report.counts).toEqual({ assignments: 0, members: 0, leads: 0 });
  });

  it.each([
    { team: "not-a-uuid" },
    { role: "administrator" },
    { team: "00000000-0000-4000-8000-000000000099" },
    { role: ["member", "lead"] },
    { team: ["", ""] },
    { team: "' OR 1=1 --" },
  ])("rejects invalid or unknown filters rather than broadening the report", async (filters) => {
    await expect(getTeamMembershipReport(admin, filters)).rejects.toBeInstanceOf(
      TeamReportFilterError,
    );
  });

  it("renders invalid and empty states, preserves selections and does not hide database failures", async () => {
    const invalid = renderToStaticMarkup(
      await TeamReportPage({ searchParams: Promise.resolve({ role: "invalid" }) }),
    );
    expect(invalid).toContain('role="alert"');
    expect(invalid).toContain("Reset filters");
    const html = renderToStaticMarkup(
      await TeamReportPage({ searchParams: Promise.resolve({ team: empty, role: "lead" }) }),
    );
    expect(html).toContain("No memberships match");
    expect(html).toContain(`value="${empty}" selected=""`);
    expect(html).toContain('value="lead" selected=""');
    const failure = vi
      .spyOn(db, "transaction")
      .mockRejectedValueOnce(new Error("Synthetic database unavailable"));
    await expect(TeamReportPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "Synthetic database unavailable",
    );
    failure.mockRestore();
    const fallback = renderToStaticMarkup(
      TeamReportError({ error: new Error("private connection detail"), reset: () => {} }),
    );
    expect(fallback).toContain("Try again");
    expect(fallback).not.toContain("private connection detail");
  });

  it("denies ordinary, leadership, archived and missing actors; page denies a non-admin", async () => {
    await expect(getTeamMembershipReport(avery)).rejects.toMatchObject({ code: "forbidden" });
    await db.update(member).set({ orgPermission: "leadership" }).where(eq(member.personId, avery));
    await expect(getTeamMembershipReport(avery)).rejects.toMatchObject({ code: "forbidden" });
    await expect(
      getTeamMembershipReport("00000000-0000-4000-8000-000000000099"),
    ).rejects.toMatchObject({ code: "forbidden" });
    mocks.principal.mockResolvedValue({ memberId: blake, orgPermission: "member" });
    await expect(TeamReportPage({ searchParams: Promise.resolve({}) })).rejects.toThrow(
      "NEXT_HTTP_ERROR_FALLBACK;404",
    );
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, admin));
    await expect(getTeamMembershipReport(admin)).rejects.toMatchObject({ code: "forbidden" });
  });
});
