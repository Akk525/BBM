import { GET as health } from "@/app/api/health/route";
import { GET as ready } from "@/app/api/ready/route";
import { createReadinessProbe, isDatabaseReady } from "@/lib/health";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/health", async (original) => {
  const actual = await original<typeof import("@/lib/health")>();
  return { ...actual, isDatabaseReady: vi.fn(actual.isDatabaseReady) };
});
afterEach(() => vi.mocked(isDatabaseReady).mockClear());

describe("health and readiness", () => {
  it("reports health without consulting the database", async () => {
    const response = health();
    expect([response.status, await response.json()]).toEqual([200, { status: "ok" }]);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(isDatabaseReady).not.toHaveBeenCalled();
  });

  it("reports readiness from the real database", async () => {
    const response = await ready();
    expect([response.status, await response.json()]).toEqual([200, { status: "ready" }]);
  });

  it("answers 503 with no reason when the database is unavailable", async () => {
    vi.mocked(isDatabaseReady).mockResolvedValueOnce(false);
    const response = await ready();
    expect([response.status, await response.json()]).toEqual([503, { status: "unavailable" }]);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("treats an error or a hang as unavailable, and recovers", async () => {
    const probe = vi
      .fn<() => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("postgresql://user:secret@host"))
      .mockReturnValueOnce(new Promise(() => {}))
      .mockResolvedValueOnce(undefined);
    const isReady = createReadinessProbe(probe, 20, 1_000);
    expect(await isReady(0)).toBe(false);
    expect(await isReady(1_000)).toBe(false);
    expect(await isReady(2_000)).toBe(true);
  });

  it("runs one probe for many callers", async () => {
    const probe = vi.fn(async () => undefined);
    const isReady = createReadinessProbe(probe, 100, 1_000);
    await Promise.all(Array.from({ length: 50 }, (_, index) => isReady(index)));
    expect(probe).toHaveBeenCalledOnce();
  });
});
