import NotFound from "@/app/not-found";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

describe("not-found page", () => {
  it("renders themed copy with a Home link and reveals nothing about the resource", () => {
    const html = renderToStaticMarkup(createElement(NotFound));
    expect(html).toContain("Page not found");
    expect(html).toContain("This page doesn&#x27;t exist or you don&#x27;t have access to it.");
    expect(html).toMatch(/<a[^>]*href="\/"[^>]*>Go to Home<\/a>/);
  });
});
