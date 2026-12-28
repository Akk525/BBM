import DealPage from "@/app/deals/[opportunityId]/page";
import DealsPage from "@/app/deals/page";
import OrganizationPage from "@/app/organizations/[organizationId]/page";
import OrganizationsPage from "@/app/organizations/page";
import Home from "@/app/page";
import { db } from "@/db/client";
import { member, person, team } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { createContact, createOpportunity, createOrganization } from "@/lib/crm/service";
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
  const organizations = async (query: Record<string, string> = {}) =>
    renderToStaticMarkup(await OrganizationsPage({ searchParams: params(query) }));
  const deals = async (query: Record<string, string> = {}) =>
    renderToStaticMarkup(await DealsPage({ searchParams: params(query) }));
  const organization = async (tab = "overview", id = organizationId) =>
    renderToStaticMarkup(
      await OrganizationPage({
        params: params({ organizationId: id }),
        searchParams: params({ tab }),
      }),
    );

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
      deal: renderToStaticMarkup(await DealPage({ params: params({ opportunityId: dealId }) })),
      overview: await organization(),
      contacts: await organization("contacts"),
      dealsTab: await organization("deals"),
      activity: await organization("activity"),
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
      () => deals(),
      () => organization(),
      () => DealPage({ params: params({ opportunityId: dealId }) }),
    ];
    for (const open of denied) await expect(open()).rejects.toThrow();
  });
});
