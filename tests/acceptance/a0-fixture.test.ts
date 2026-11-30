// Adapted from Claude’s independent Cycle 01 acceptance suite (reviewed 3644cf4).
import { describe, expect, it } from "vitest";
import { world } from "./fixture";
describe("acceptance fixture", () => {
  it("builds the persona world", async () => {
    const w = await world();
    expect(Object.values(w).filter((v) => typeof v === "string").length).toBeGreaterThan(20);
  }, 30000);
});
