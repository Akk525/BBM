import { TeamAccessTable } from "@/app/admin/access/team-access-table";
import Home from "@/app/home";
import OrganizationPage from "@/app/organizations/[organizationId]/page";
import CrmPage from "@/app/organizations/page";
import { db } from "@/db/client";
import { member, person, team } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  archiveOrganization,
  createContact,
  createOpportunity,
  createOrganization,
} from "@/lib/crm/service";
import { finishMeeting, saveBoardMeeting } from "@/lib/meetings/service";
import { saveEvent, saveProject, saveTask } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const mocks = vi.hoisted(() => ({ principal: vi.fn() }));
vi.mock("@/lib/authz/guards", () => ({ requirePagePrincipal: mocks.principal }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => "/",
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
async function addMember(displayName: string, permission: "administrator" | "member" = "member") {
  const [identity] = await db.insert(person).values({ kind: "member" }).returning();
  if (!identity) throw new Error("Missing synthetic identity");
  await db.insert(member).values({ personId: identity.id, displayName, orgPermission: permission });
  return identity.id;
}

describe("Slice 2 authorized workspace presentation", () => {
  let admin: string;
  let ordinary: string;
  let operator: string;
  let organizationId: string;
  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic administrator", "administrator");
    ordinary = await addMember("Synthetic education lead");
    operator = await addMember("Synthetic operations member");
    const archived = await addMember("Synthetic archived member");
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, archived));
    const [education, operations] = await db
      .insert(team)
      .values([
        { name: "Education", slug: "education" },
        { name: "Operations / Partnerships", slug: "operations-partnerships" },
      ])
      .returning();
    if (!education || !operations) throw new Error("Missing synthetic teams");
    await setTeamAccess(admin, ordinary, education.id, "lead");
    await setTeamAccess(admin, operator, operations.id, "member");
    organizationId = await createOrganization(admin, {
      name: "Restricted synthetic partner",
      description: "CRM-only record",
      website: null,
    });
  });

  it("keeps CRM records and organization-wide member counts out of an ordinary member overview", async () => {
    mocks.principal.mockResolvedValue({ memberId: ordinary, orgPermission: "member" });
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain("Education");
    expect(html).toContain('aria-label="Your teams: 1"');
    expect(html).toContain('aria-label="Lead assignments: 1"');
    expect(html).not.toContain("Restricted synthetic partner");
    expect(html).not.toContain("Active organizations");
    expect(html).not.toContain("Active members");
    expect(html).not.toContain('href="/admin/access"');
    expect(html).not.toContain("New organization");
  });

  it("lets a CRM reader inspect summaries without exposing a creation action", async () => {
    mocks.principal.mockResolvedValue({ memberId: operator, orgPermission: "member" });
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain("Restricted synthetic partner");
    expect(html).toContain('aria-label="Active organizations: 1"');
    const directory = renderToStaticMarkup(await CrmPage({ searchParams: Promise.resolve({}) }));
    expect(directory).toContain("Restricted synthetic partner");
    expect(directory).not.toContain("New organization");
    expect(html).not.toContain("New organization");
    expect(html).not.toContain("Active members");
  });

  it("derives administrator summaries from active database records and excludes archived relationships", async () => {
    const archived = await createOrganization(admin, {
      name: "Archived synthetic partner",
      description: "Archived fixture",
      website: null,
    });
    await archiveOrganization(admin, archived);
    for (const [title, offset] of [
      ["Overdue scoped follow-up", -2],
      ["Upcoming scoped follow-up", 2],
    ] as const) {
      const date = new Date();
      date.setUTCDate(date.getUTCDate() + offset);
      await createOpportunity(admin, organizationId, {
        title,
        description: "Synthetic follow-up",
        kind: "collaboration",
        nextFollowUp: date.toISOString().slice(0, 10),
      });
    }
    mocks.principal.mockResolvedValue({ memberId: admin, orgPermission: "administrator" });
    const html = renderToStaticMarkup(await Home());
    expect(html).toContain('aria-label="Active members: 3"');
    expect(html).toContain('aria-label="Active organizations: 1"');
    expect(html).not.toContain("New organization");
    expect(html).toContain('aria-label="Overdue follow-ups: 1"');
    expect(html).toContain('aria-label="Upcoming follow-ups: 1"');
    expect(html).toContain("Overdue scoped follow-up");
    expect(html).toContain("Upcoming scoped follow-up");
    const attention = html.split('aria-labelledby="attention-heading"')[1]?.split("</section>")[0];
    expect(attention).toContain("Overdue scoped follow-up");
    expect(attention).toContain("Follow-up overdue");
    expect(attention).toContain("Synthetic administrator");
    expect(attention).not.toContain("Upcoming scoped follow-up");
    expect(html.split('aria-labelledby="upcoming-heading"')[1]).toContain(
      "Upcoming scoped follow-up",
    );
    expect(html).toContain("Recent updates");
    expect(html).toContain("Organization added");
    expect(html).not.toContain("Archived synthetic partner");
    expect(html).toContain('aria-label="Active projects: 0"');
    expect(html).not.toContain("Pending decisions");
  });

  it("stops calling a board meeting next once it has been held", async () => {
    mocks.principal.mockResolvedValue({ memberId: admin });
    const id = await saveBoardMeeting(admin, {
      title: "Synthetic board meeting",
      heldAt: new Date(Date.now() + 36e5).toISOString(),
      agenda: "",
      notes: "",
      status: "scheduled",
      minutesUrl: "",
      minutesSectionUrl: "",
    });
    expect(renderToStaticMarkup(await Home())).toContain("Next meeting");
    await finishMeeting(admin, id);
    expect(renderToStaticMarkup(await Home())).not.toContain("Next meeting");
  });

  it("summarizes authorized work without leaking projects through team membership", async () => {
    const education = await db.query.team.findFirst({ where: eq(team.slug, "education") });
    if (!education) throw new Error("Missing team");
    const projectId = await saveProject(admin, {
      name: "Restricted project summary",
      teamId: education.id,
      description: "",
      type: "education",
      status: "active",
      dueDate: "",
    });
    const yesterday = new Date();
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    await saveTask(admin, {
      projectId,
      title: "Private assigned work",
      description: "",
      meetingId: "",
      assigneeId: admin,
      status: "todo",
      priority: "high",
      dueDate: yesterday.toISOString().slice(0, 10),
    });
    const tomorrow = new Date();
    tomorrow.setUTCDate(tomorrow.getUTCDate() + 1);
    await saveEvent(admin, {
      teamId: education.id,
      title: "Visible team event",
      description: "",
      location: "",
      startsAt: tomorrow.toISOString(),
      endsAt: tomorrow.toISOString(),
    });
    mocks.principal.mockResolvedValue({ memberId: ordinary, orgPermission: "member" });
    const scoped = renderToStaticMarkup(await Home());
    expect(scoped).toContain('aria-label="Active projects: 0"');
    expect(scoped).toContain('aria-label="Open tasks: 0"');
    expect(scoped).toContain('aria-label="Upcoming events: 1"');
    expect(scoped).toContain("Visible team event");
    expect(scoped).not.toContain("Restricted project summary");
    expect(scoped).not.toContain("Private assigned work");
    mocks.principal.mockResolvedValue({ memberId: admin, orgPermission: "administrator" });
    const full = renderToStaticMarkup(await Home());
    expect(full).toContain('aria-label="Active projects: 1"');
    expect(full).toContain('aria-label="Open tasks: 1"');
    expect(full).toContain("Private assigned work");
    expect(full).toContain("Task overdue (1 day)");
  });

  it("renders a member directory instead of mounting every member-by-team role control", () => {
    const html = renderToStaticMarkup(
      createElement(TeamAccessTable, {
        members: [
          { id: ordinary, displayName: "Synthetic education lead", orgPermission: "member" },
        ],
        teams: [{ id: "34800000-0000-4000-8000-000000000099", name: "Education" }],
        memberships: [],
      }),
    );
    expect(html).toContain("Organization role");
    expect(html).toContain("No verticals assigned");
    expect(html).toContain('aria-label="Manage access for Synthetic education lead"');
    expect(html).not.toContain('aria-label="Role for');
    expect(html).not.toContain('name="memberId"');
    const empty = renderToStaticMarkup(
      createElement(TeamAccessTable, { members: [], teams: [], memberships: [] }),
    );
    expect(empty).toContain("No active members");
    expect(empty).toContain("after access is approved");
    expect(empty).not.toContain(">Clear filters</button>");
  });

  it("uses the canonical relationship view with read-only properties for CRM readers", async () => {
    await createContact(admin, organizationId, {
      displayName: "Synthetic liaison",
      title: "Coordinator",
      email: null,
      notes: "Persisted contact context",
    });
    await createOpportunity(admin, organizationId, {
      title: "Persisted opportunity",
      description: "Existing work",
      kind: "collaboration",
      nextFollowUp: null,
    });
    mocks.principal.mockResolvedValue({ memberId: operator, orgPermission: "member" });
    const renderRecord = async (tab: string) =>
      renderToStaticMarkup(
        await OrganizationPage({
          params: Promise.resolve({ organizationId }),
          searchParams: Promise.resolve({ tab }),
        }),
      );
    const overview = await renderRecord("overview");
    expect(overview).toContain("Properties");
    expect(overview).toContain("Synthetic administrator");
    expect(overview).toContain("No follow-ups scheduled");
    expect(overview).not.toContain("Edit organization");
    expect(overview).not.toContain("Archive organization");
    const contacts = await renderRecord("contacts");
    expect(contacts).toContain("Synthetic liaison");
    expect(contacts).toContain("Persisted contact context");
    expect(contacts).not.toContain("Edit contact");
    expect(contacts).not.toContain("Add contact");
    const opportunities = await renderRecord("deals");
    expect(opportunities).toContain("Persisted opportunity");
    expect(opportunities).not.toContain("Save stage");
    expect(opportunities).not.toContain("Add deal");
  });

  it("falls back to the overview for unknown tabs and closes editing on archived records", async () => {
    mocks.principal.mockResolvedValue({ memberId: admin, orgPermission: "administrator" });
    const props = { params: Promise.resolve({ organizationId }) };
    const html = renderToStaticMarkup(
      await OrganizationPage({
        ...props,
        searchParams: Promise.resolve({ tab: "unsupported" }),
      }),
    );
    expect(html).toContain("Follow-ups");
    expect(html).toContain("Edit organization");
    await archiveOrganization(admin, organizationId);
    const archived = renderToStaticMarkup(await OrganizationPage(props));
    expect(archived).toContain("Archived");
    expect(archived).not.toContain("Edit organization");
    expect(archived).not.toContain("Archive organization");
  });

  it("denies direct relationship-detail access to ordinary members", async () => {
    mocks.principal.mockResolvedValue({ memberId: ordinary, orgPermission: "member" });
    await expect(
      OrganizationPage({ params: Promise.resolve({ organizationId }) }),
    ).rejects.toThrow();
  });
});
