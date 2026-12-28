import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("UI overhaul route map", () => {
  it("serves people and access routes only at their new paths", () => {
    for (const removed of ["app/members", "app/admin/teams", "app/admin/access/report"]) {
      expect(existsSync(removed), removed).toBe(false);
    }
    for (const added of [
      "app/people/page.tsx",
      "app/people/[memberId]/page.tsx",
      "app/people/positions/page.tsx",
      "app/people/positions/[positionId]/page.tsx",
      "app/admin/access/page.tsx",
    ]) {
      expect(existsSync(added), added).toBe(true);
    }
  });

  it("serves organizations and deals only at their new paths", () => {
    expect(existsSync("app/crm"), "app/crm").toBe(false);
    for (const added of [
      "app/organizations/page.tsx",
      "app/organizations/[organizationId]/page.tsx",
      "app/deals/page.tsx",
      "app/deals/[opportunityId]/page.tsx",
    ]) {
      expect(existsSync(added), added).toBe(true);
    }
  });

  it("links nowhere to the removed CRM addresses", () => {
    const files = ["app", "lib"].flatMap((root) =>
      readdirSync(root, { recursive: true, encoding: "utf8" })
        .filter((file) => /\.tsx?$/.test(file))
        .map((file) => `${root}/${file}`),
    );
    expect(files.length).toBeGreaterThan(100);
    const stale = files.filter((file) => /["'`]\/crm\b/.test(readFileSync(file, "utf8")));
    expect(stale).toEqual([]);
  });
});
