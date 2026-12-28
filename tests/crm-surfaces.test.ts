import DealPage from "@/app/deals/[opportunityId]/page";
import DealsPage from "@/app/deals/page";
import OrganizationPage from "@/app/organizations/[organizationId]/page";
import OrganizationsPage from "@/app/organizations/page";
import Home from "@/app/page";
import { db } from "@/db/client";
import { member, person, team } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  CrmAccessError,
  archiveContact,
  archiveOpportunity,
  archiveOrganization,
  createContact,
  createOpportunity,
  createOrganization,
  listContacts,
  updateOpportunityStage,
} from "@/lib/crm/service";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

const mocks = vi.hoisted(() => ({ principal: vi.fn(), path: "/organizations" }));
vi.mock("@/lib/authz/guards", () => ({ requirePagePrincipal: mocks.principal }));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  usePathname: () => mocks.path,
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

type Permission = "administrator" | "leadership" | "member";
async function addMember(displayName: string, orgPermission: Permission = "member") {
  const [identity] = await db.insert(person).values({ kind: "member" }).returning();
  if (!identity) throw new Error("Missing synthetic identity");
  await db.insert(member).values({ personId: identity.id, displayName, orgPermission });
  return identity.id;
}
const params = <T extends object>(value: T) => Promise.resolve(value);

describe("Organizations and Deals pages", () => {
  let admin: string;
  let ordinary: string;
  let reader: string;
  let editor: string;
  let organizationId: string;
  let dealId: string;

  const as = (memberId: string, orgPermission: Permission = "member") =>
    mocks.principal.mockResolvedValue({ memberId, orgPermission });
  const organizations = async (query: Record<string, string | string[]> = {}) =>
    renderToStaticMarkup(await OrganizationsPage({ searchParams: params(query) }));
  const deals = async (query: Record<string, string | string[]> = {}) =>
    renderToStaticMarkup(await DealsPage({ searchParams: params(query) }));
  const organization = async (tab = "overview", id = organizationId) =>
    renderToStaticMarkup(
      await OrganizationPage({
        params: params({ organizationId: id }),
        searchParams: params({ tab }),
      }),
    );

  const deal = async (tab = "overview", id = dealId) =>
    renderToStaticMarkup(
      await DealPage({ params: params({ opportunityId: id }), searchParams: params({ tab }) }),
    );
  const rows = (html: string) => (html.match(/data-row-id=/g) ?? []).length;
  const tabCount = (html: string, label: string) =>
    new RegExp(`${label}<span class="tab-count">(\\d+)</span>`).exec(html)?.[1];
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const addDeal = (title: string, nextFollowUp: string | null) =>
    createOpportunity(admin, organizationId, {
      title,
      description: "",
      kind: "grant",
      nextFollowUp,
    });

  beforeEach(async () => {
    await resetDb();
    admin = await addMember("Synthetic administrator", "administrator");
    ordinary = await addMember("Synthetic ordinary member");
    reader = await addMember("Synthetic operations member");
    editor = await addMember("Synthetic operations lead");
    const [operations] = await db
      .insert(team)
      .values({ name: "Operations / Partnerships", slug: "operations-partnerships" })
      .returning();
    if (!operations) throw new Error("Missing synthetic team");
    await setTeamAccess(admin, reader, operations.id, "member");
    await setTeamAccess(admin, editor, operations.id, "lead");
    organizationId = await createOrganization(admin, {
      name: "Synthetic partner",
      description: "Partner description",
      website: "https://partner.example",
    });
    await createContact(admin, organizationId, {
      displayName: "Synthetic liaison",
      title: "Coordinator",
      email: "liaison@partner.example",
      notes: "Private contact note",
    });
    dealId = await createOpportunity(admin, organizationId, {
      title: "Synthetic sponsorship",
      description: "Deal description",
      kind: "sponsorship",
      nextFollowUp: "2030-01-10",
    });
    as(admin, "administrator");
  });

  it("calls records Organizations and Deals everywhere", async () => {
    const pages = {
      organizations: await organizations(),
      archived: await organizations({ view: "archived" }),
      deals: await deals(),
      home: renderToStaticMarkup(await Home()),
      deal: await deal(),
      overview: await organization(),
      contacts: await organization("contacts"),
      dealsTab: await organization("deals"),
      projects: await organization("projects"),
      activity: await organization("activity"),
      dealActivity: await deal("activity"),
      contactsView: await organizations({ view: "contacts" }),
      inactive: await deals({ view: "inactive" }),
    };
    for (const [page, html] of Object.entries(pages)) {
      const visible = html.replace(/<[^>]*>/g, " ");
      const labels = [...html.matchAll(/(?:aria-label|placeholder|title)="([^"]*)"/g)].map(
        (match) => match[1],
      );
      expect(`${visible} ${labels.join(" ")}`, page).not.toMatch(
        /relationship|opportunit|pipeline/i,
      );
    }
    expect(pages.organizations).toContain("<h1>Organizations</h1>");
    expect(pages.deals).toContain("<h1>Deals</h1>");
    expect(pages.dealsTab).toContain("Synthetic sponsorship");
  });

  it("refuses every CRM page to members without CRM access", async () => {
    as(ordinary);
    const denied = [
      () => organizations(),
      () => organizations({ view: "archived" }),
      () => organizations({ view: "contacts" }),
      () => deals(),
      () => deals({ view: "inactive" }),
      () => organization(),
      () => organization("contacts"),
      () => deal(),
      () => deal("activity"),
    ];
    for (const open of denied) await expect(open()).rejects.toThrow("NEXT_HTTP_ERROR_FALLBACK;404");
    await expect(listContacts(ordinary)).rejects.toThrow(CrmAccessError);
  });

  it("lists active contacts of active organizations with their organization", async () => {
    const left = await createContact(admin, organizationId, {
      displayName: "Departed contact",
      title: null,
      email: null,
      notes: "",
    });
    await archiveContact(admin, left);
    const closed = await createOrganization(admin, {
      name: "Closed partner",
      description: "",
      website: null,
    });
    await createContact(admin, closed, {
      displayName: "Contact at closed partner",
      title: null,
      email: null,
      notes: "",
    });
    await archiveOrganization(admin, closed);
    expect(await listContacts(reader)).toMatchObject([
      { displayName: "Synthetic liaison", organizationId, organizationName: "Synthetic partner" },
    ]);
    as(reader);
    const html = await organizations({ view: "contacts" });
    expect(rows(html)).toBe(1);
    expect(html).toContain("liaison@partner.example");
    expect(html).not.toContain("Departed contact");
    expect(html).not.toContain("Contact at closed partner");
    expect(rows(await organizations({ view: "contacts", q: "LIAISON" }))).toBe(1);
    expect(rows(await organizations({ view: "contacts", q: "synthetic partner" }))).toBe(1);
    expect(rows(await organizations({ view: "contacts", q: "nobody" }))).toBe(0);
  });

  it("filters organizations and shows their open deals and next follow-up", async () => {
    await createOrganization(admin, { name: "Other partner", description: "", website: null });
    const all = await organizations();
    expect(rows(all)).toBe(2);
    expect(all).toContain("Jan 10, 2030");
    expect(rows(await organizations({ q: "SYNTHETIC" }))).toBe(1);
    expect(rows(await organizations({ q: "partner description" }))).toBe(1);
    expect(rows(await organizations({ owner: admin }))).toBe(2);
    expect(rows(await organizations({ owner: "unassigned" }))).toBe(0);
    expect(rows(await organizations({ view: "archived" }))).toBe(0);
    expect(rows(await organizations({ q: ["a", "b"], view: ["x"], peek: ["y"] }))).toBe(2);
  });

  it("splits deals into open, overdue, next 7 days, and dormant or closed", async () => {
    await addDeal("Late deal", inDays(-3));
    await addDeal("Soon deal", inDays(3));
    const dormant = await addDeal("Quiet deal", inDays(-3));
    await updateOpportunityStage(admin, dormant, "dormant");
    const archived = await addDeal("Archived deal", inDays(-3));
    await archiveOpportunity(admin, archived);

    const open = await deals();
    expect(rows(open)).toBe(3);
    expect(open).not.toContain("Quiet deal");
    expect(open).not.toContain("Archived deal");
    expect(
      ["Open", "Overdue", "Next 7 days", "Dormant and closed"].map((v) => tabCount(open, v)),
    ).toEqual(["3", "1", "1", "1"]);
    const views = { overdue: "Late deal", next7: "Soon deal", inactive: "Quiet deal" };
    for (const [view, title] of Object.entries(views)) {
      const html = await deals({ view });
      expect(rows(html), view).toBe(1);
      expect(html, view).toContain(title);
    }
    expect(rows(await deals({ q: "SOON" }))).toBe(1);
    expect(rows(await deals({ stage: "prospect" }))).toBe(3);
    expect(rows(await deals({ stage: "active" }))).toBe(0);
    expect(rows(await deals({ owner: reader }))).toBe(0);
    // A stage outside the view, or an unknown value, is ignored rather than hiding everything.
    expect(rows(await deals({ stage: "dormant" }))).toBe(3);
    expect(rows(await deals({ stage: "nonsense", owner: "nonsense", view: "nonsense" }))).toBe(3);
  });

  it("offers changes to Operations leads and none to Operations members", async () => {
    const controls = [
      ["organizations", () => organizations(), "New organization"],
      ["organization", () => organization(), "Edit organization"],
      ["organization", () => organization(), "Archive organization"],
      ["contacts", () => organization("contacts"), "Add contact"],
      ["contacts", () => organization("contacts"), "Edit contact"],
      ["contacts", () => organization("contacts"), "Archive contact"],
      ["organization deals", () => organization("deals"), "Add deal"],
      ["deals", () => deals(), "Add deal"],
      ["deal", () => deal(), "Edit deal"],
      ["deal", () => deal(), "Archive deal"],
      ["deal", () => deal(), "Save stage for Synthetic sponsorship"],
    ] as const;
    for (const [page, open, control] of controls) {
      as(editor);
      expect(await open(), `${page}: ${control}`).toContain(control);
      as(reader);
      expect(await open(), `${page}: ${control}`).not.toContain(control);
    }
  });

  it("offers no changes on archived records", async () => {
    await archiveOpportunity(admin, dealId);
    expect(await deal()).toContain("Archived");
    expect(await deal()).not.toMatch(/Edit deal|Archive deal|Save stage/);
    await archiveOrganization(admin, organizationId);
    for (const tab of ["overview", "contacts", "deals"])
      expect(await organization(tab)).not.toMatch(/Edit |Add |Archive (contact|organization)/);
  });

  it("shows who changed what, by name, without the changed values", async () => {
    await updateOpportunityStage(editor, dealId, "active");
    const text = (html: string) => html.replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
    const history = text(await organization("activity"));
    expect(history).toContain("Synthetic operations lead updated deal Synthetic sponsorship Stage");
    expect(history).toContain("Synthetic administrator added contact Synthetic liaison");
    expect(history).toContain("Synthetic administrator added organization");
    expect(history).not.toContain("Private contact note");
    const own = text(await deal("activity"));
    expect(own).toContain("Synthetic operations lead updated this deal Stage");
    expect(own).not.toContain("Synthetic liaison");
  });
});
