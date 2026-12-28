import { AppShell } from "@/app/components/app-shell";
import {
  activeHref,
  breadcrumbsFor,
  buildNavigation,
  commandDestinations,
} from "@/app/components/navigation-model";
import type { ShellIdentity } from "@/lib/workspace/shell-identity";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => navigation.path,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
afterEach(() => {
  navigation.path = "/";
});

const newcomer: ShellIdentity = {
  name: "Synthetic newcomer",
  permission: "member",
  admin: false,
  crm: false,
  board: false,
  teams: [],
  projects: [],
};
const operator: ShellIdentity = {
  ...newcomer,
  name: "Synthetic operator",
  crm: true,
  board: true,
  teams: [{ id: "t-ops", name: "Operations / Partnerships", role: "lead" }],
  projects: [{ id: "p-portal", name: "Sponsor Portal", role: "lead" }],
};
const administrator: ShellIdentity = { ...operator, permission: "administrator", admin: true };

const render = (identity: ShellIdentity | null) =>
  renderToStaticMarkup(
    createElement(AppShell, { identity }, createElement("main", null, "Content")),
  );
const hrefs = (identity: ShellIdentity) =>
  commandDestinations(buildNavigation(identity)).map((entry) => entry.href);

describe("navigation built from capabilities", () => {
  it("gives a new member the member-open destinations and nothing else", () => {
    expect(hrefs(newcomer)).toEqual([
      "/",
      "/work",
      "/people",
      "/projects",
      "/meetings",
      "/teams",
      "/calendar",
      "/documents",
      "/settings",
    ]);
    const html = render(newcomer);
    expect(html).not.toContain("My projects");
    expect(html).toContain("All verticals");
    expect(html).not.toContain('href="/organizations');
    expect(html).not.toContain('href="/admin');
  });

  it("adds CRM destinations, pinned projects and verticals for an Operations project lead", () => {
    expect(hrefs(operator)).toEqual([
      "/",
      "/work",
      "/people",
      "/organizations",
      "/deals",
      "/projects",
      "/meetings",
      "/projects/p-portal",
      "/teams/t-ops",
      "/teams",
      "/calendar",
      "/documents",
      "/settings",
    ]);
    const html = render(operator);
    expect(html).toContain("Organizations");
    expect(html).toContain("Deals");
    expect(html).toContain("My projects");
    expect(html).not.toContain("Relationships");
  });

  it("shows Admin only to administrators", () => {
    expect(hrefs(administrator)).toContain("/admin/access");
    expect(hrefs(operator)).not.toContain("/admin/access");
  });

  it("marks exactly one destination active, preferring the most specific", () => {
    const nav = buildNavigation(administrator);
    expect(activeHref(nav, "/")).toBe("/");
    expect(activeHref(nav, "/deals")).toBe("/deals");
    expect(activeHref(nav, "/deals/x")).toBe("/deals");
    expect(activeHref(nav, "/organizations/org-1")).toBe("/organizations");
    expect(activeHref(nav, "/projects/p-portal")).toBe("/projects/p-portal");
    expect(activeHref(nav, "/projects/other")).toBe("/projects");
    expect(activeHref(nav, "/people/positions/x")).toBe("/people");
    expect(activeHref(nav, "/admin/positions")).toBe("/admin/access");
    navigation.path = "/deals";
    // One in the sidebar and one in the phone bar; only one of the two is ever on screen.
    const [sidebar, phone] = render(administrator).split('class="phone-bar"');
    for (const html of [sidebar, phone]) {
      const active = html?.match(/<a[^>]*aria-current="page"[^>]*>/g) ?? [];
      expect(active).toHaveLength(1);
      expect(active[0]).toContain('href="/deals"');
    }
  });

  it("uses a distinct icon for every primary destination", () => {
    const { sections, footer } = buildNavigation(administrator);
    const icons = [...sections.flatMap((section) => section.items), ...footer]
      .filter((item) => item.icon !== "pinned")
      .map((item) => item.icon);
    expect(new Set(icons).size).toBe(icons.length);
  });

  it("names breadcrumbs after the new areas", () => {
    expect(breadcrumbsFor("/people/abc")).toEqual([
      { name: "People", href: "/people" },
      { name: "Person" },
    ]);
    expect(breadcrumbsFor("/deals")).toEqual([{ name: "Deals" }]);
    expect(breadcrumbsFor("/deals/x")).toEqual([
      { name: "Deals", href: "/deals" },
      { name: "Deal" },
    ]);
    expect(breadcrumbsFor("/admin/positions")).toEqual([
      { name: "Admin", href: "/admin/access" },
      { name: "Positions" },
    ]);
    expect(breadcrumbsFor("/")).toEqual([{ name: "Home" }]);
    expect(breadcrumbsFor("/admin")).toEqual([{ name: "Admin" }]);
    expect(breadcrumbsFor("/people/positions")).toEqual([
      { name: "People", href: "/people" },
      { name: "Positions" },
    ]);
    expect(breadcrumbsFor("/people/positions/p1")).toEqual([
      { name: "People", href: "/people" },
      { name: "Positions", href: "/people/positions" },
      { name: "Position" },
    ]);
    expect(breadcrumbsFor("/nowhere")).toEqual([{ name: "Home" }]);
  });

  it("moves the theme into the account menu and keeps the search entry point", () => {
    const html = render(newcomer);
    expect(html).toContain("Search or jump to");
    expect(html).toContain("Account menu for Synthetic newcomer");
    expect(html).not.toContain('aria-label="Theme"');
    expect(html).toMatch(/<button[^>]*class="command-trigger"[^>]*aria-label="Search or jump to"/);
    expect(html).toMatch(/account-menu-trigger[\s\S]*?<span class="account-menu-name">/);
  });

  it("does not render an authenticated shell without an active identity", () => {
    expect(render(null)).toBe("<main>Content</main>");
  });
});
