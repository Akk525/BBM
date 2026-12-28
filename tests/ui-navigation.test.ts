import { AppShell } from "@/app/components/app-shell";
import {
  activeHref,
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
    expect(html).toContain("Verticals");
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
      "/teams",
      "/calendar",
      "/documents",
      "/projects/p-portal",
      "/teams/t-ops",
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

  it("has no breadcrumbs or sidebar toggle, and caps the shortcuts so the menu fits", () => {
    const many = (count: number) =>
      Array.from(
        { length: count },
        (_, n) => ({ id: `x${n}`, name: `X${n}`, role: "lead" }) as const,
      );
    const html = render({ ...administrator, projects: many(9), teams: many(9) });
    expect(html).not.toContain("Breadcrumb");
    expect(html).not.toContain("Collapse sidebar");
    const nav = buildNavigation({ ...administrator, projects: many(9), teams: many(9) });
    const pinned = nav.sections
      .flatMap((section) => section.items)
      .filter((x) => x.icon === "pinned");
    expect(pinned).toHaveLength(5);
  });

  it("moves the theme into the account menu and keeps the search entry point", () => {
    const html = render(newcomer);
    expect(html).toContain("Search or jump to");
    expect(html).toContain("Account menu for Synthetic newcomer");
    expect(html).not.toContain('aria-label="Theme"');
    expect(html).toMatch(/<button[^>]*class="command-trigger"[^>]*aria-label="Search or jump to"/);
    expect(html).toMatch(/account-menu-trigger[\s\S]*?<span class="account-menu-name"[^>]*>/);
  });

  it("does not render an authenticated shell without an active identity", () => {
    expect(render(null)).toBe("<main>Content</main>");
  });
});
