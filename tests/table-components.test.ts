import { DataTable } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { withParams } from "@/app/components/url-params";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/people",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams("view=leads&q=ava"),
}));

// FilterForm requires a children prop in its type; children are passed as createElement arguments.
const noChildren = { children: null };
const field = createElement("input", { name: "q" });

describe("table building blocks", () => {
  it("sets and clears query parameters without disturbing the rest", () => {
    expect(withParams("view=leads&q=ava", { peek: "p1" })).toBe("?view=leads&q=ava&peek=p1");
    expect(withParams("view=leads&peek=p1", { peek: null })).toBe("?view=leads");
    expect(withParams("", { q: "" })).toBe("");
  });

  it("renders rows whose first cell opens the peek and keeps one row in the tab order", () => {
    const html = renderToStaticMarkup(
      createElement(DataTable, {
        caption: "People",
        label: "People table",
        columns: ["Name", "Verticals"],
        peek: true,
        rows: [
          { id: "a", href: "/people/a", cells: ["Avery", "Research"] },
          { id: "b", href: "/people/b", cells: ["Blake", "Development"] },
        ],
      }),
    );
    expect(html).toContain('href="/people?view=leads&amp;q=ava&amp;peek=a"');
    expect(html.match(/tabindex="0"/g)?.length).toBe(2); // the scroll region and the first row
    expect(html).toContain("<caption");
  });

  it("drops the Apply button from view in live mode but keeps it for assistive technology", () => {
    const live = renderToStaticMarkup(
      createElement(FilterForm, { ...noChildren, action: "/people", live: true }, field),
    );
    expect(live).toContain('class="button button-secondary sr-only"');
    const classic = renderToStaticMarkup(
      createElement(FilterForm, { ...noChildren, action: "/people" }, field),
    );
    expect(classic).toContain("Apply filters");
    expect(classic).not.toContain('sr-only"');
  });
});
