import { existsSync } from "node:fs";
import { describe, expect, it } from "vitest";

describe("Phase 1 route map", () => {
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
});
