import { AppShell, type ShellIdentity } from "@/app/components/app-shell";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ path: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => navigation.path }));
afterEach(() => {
  navigation.path = "/";
});
const member: ShellIdentity = {
  name: "Synthetic member",
  permission: "member",
  admin: false,
  crm: false,
  board: false,
  teams: [
    { id: "education", name: "Education", role: "member" },
    { id: "research", name: "Research", role: "lead" },
  ],
  projects: [],
};
function render(identity: ShellIdentity | null) {
  return renderToStaticMarkup(
    createElement(AppShell, { identity }, createElement("main", null, "Content")),
  );
}
describe("workspace navigation capabilities", () => {
  it("shows multiple team memberships without exposing unauthorized links", () => {
    const html = render(member);
    expect(html).toContain("Internal instructors and teaching assistants");
    expect(html).toContain("Research");
    expect(html).not.toContain('href="/admin/access"');
    expect(html).not.toContain('href="/crm"');
    for (const route of ["/work", "/teams", "/projects", "/calendar", "/meetings", "/documents"]) {
      expect(html).toContain(`href="${route}"`);
    }
    expect(html).toContain("Overview");
  });
  it("shows administration and CRM only for their supplied capabilities", () => {
    const html = render({ ...member, permission: "administrator", admin: true, crm: true });
    expect(html).toContain('href="/admin/access"');
    expect(html).not.toContain('href="/admin/access/report"');
    expect(html).toContain('href="/crm"');
    expect(html).toContain("Relationships");
    expect(html).toContain("Administration");
    expect(html).not.toContain("BUM");
    const leadership = render({ ...member, permission: "leadership", crm: true });
    expect(leadership).toContain('href="/crm"');
    expect(leadership).not.toContain('href="/admin/access"');
  });
  it("keeps contextual pipeline and report routes under their parent navigation items", () => {
    for (const [path, parent] of [
      ["/crm/pipeline", "/crm"],
      ["/admin/access/report", "/admin/access"],
    ] as const) {
      navigation.path = path;
      const html = render({ ...member, permission: "administrator", admin: true, crm: true });
      const active = html.match(/<a[^>]*aria-current="page"[^>]*>/g) ?? [];
      expect(active).toHaveLength(1);
      expect(active[0]).toContain(`href="${parent}"`);
      expect(html).not.toContain(`href="${path}"`);
    }
  });
  it("does not render an authenticated shell without an active identity", () => {
    expect(render(null)).toBe("<main>Content</main>");
  });
});
