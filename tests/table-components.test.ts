import { DataTable } from "@/app/components/data-table";
import { FilterForm } from "@/app/components/filter-form";
import { withParams } from "@/app/components/url-params";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

const navigation = vi.hoisted(() => ({ search: "view=leads&q=ava" }));
vi.mock("next/navigation", () => ({
  usePathname: () => "/people",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(navigation.search),
}));

// FilterForm requires a children prop in its type; children are passed as createElement arguments.
const noChildren = { children: null };
const field = createElement("input", { name: "q" });

describe("table building blocks", () => {
  afterEach(() => {
    navigation.search = "view=leads&q=ava";
  });

  const sorted = (search: string, defaultSort?: string) => {
    navigation.search = search;
    const html = renderToStaticMarkup(
      createElement(DataTable, {
        caption: "Deals",
        label: "Deals",
        columns: ["Deal", "Follow-up"],
        defaultSort,
        rows: [
          { id: "b", href: "/deals/b", cells: ["Beta", "Jan 9"], sort: ["Beta", "2030-01-09"] },
          { id: "a", href: "/deals/a", cells: ["alpha", "None"], sort: ["alpha", ""] },
          { id: "c", href: "/deals/c", cells: ["Gamma", "Jan 10"], sort: ["Gamma", "2030-01-10"] },
        ],
      }),
    );
    return {
      html,
      order: [...html.matchAll(/data-row-id="(\w)"/g)].map((match) => match[1]).join(""),
    };
  };

  it("sorts by the column in the URL, ignoring case and keeping empty values last", () => {
    expect(sorted("").order).toBe("bac");
    expect(sorted("sort=0").order).toBe("abc");
    expect(sorted("sort=-0").order).toBe("cba");
    expect(sorted("sort=1").order).toBe("bca");
    expect(sorted("sort=-1").order).toBe("cba");
    expect(sorted("", "1").order).toBe("bca");
    for (const invalid of ["sort=9", "sort=x", "sort=-", "sort=1.5"])
      expect(sorted(invalid).order, invalid).toBe("bac");
  });

  it("announces the sorted column and offers the same choice on narrow screens", () => {
    const { html } = sorted("sort=-1");
    expect(html).toMatch(/<th[^>]*aria-sort="descending"[^>]*><button[^>]*>Follow-up/);
    expect(html.match(/aria-sort=/g)).toHaveLength(1);
    expect(html).toContain('aria-label="Sort Deals"');
  });

  it("offers no sorting when rows carry no sort values", () => {
    const html = renderToStaticMarkup(
      createElement(DataTable, {
        caption: "Plain",
        label: "Plain",
        columns: ["Name"],
        rows: [{ id: "a", href: "/x/a", cells: ["A"] }],
      }),
    );
    expect(html).not.toContain("sort-button");
    expect(html).not.toContain("Sort Plain");
  });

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
