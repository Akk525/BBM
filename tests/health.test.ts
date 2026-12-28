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

  it("treats an error or a hang as unavailable, ends the hang, and recovers", async () => {
    const probe = vi
      .fn<(signal: AbortSignal) => Promise<unknown>>()
      .mockRejectedValueOnce(new Error("postgresql://user:secret@host"))
      .mockImplementationOnce(
        (signal) =>
          new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
      )
      .mockResolvedValueOnce(undefined);
    const isReady = createReadinessProbe(probe, 20, 1_000);
    expect(await isReady(0)).toBe(false);
    expect(await isReady(1_000)).toBe(false);
    expect(await isReady(2_000)).toBe(true);
  });

  it("never starts a second probe while one is still running", async () => {
    let finish = () => {};
    const probe = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    );
    const isReady = createReadinessProbe(probe, 10, 1);
    const answers = Array.from({ length: 20 }, (_, index) => isReady(index * 1_000));
    expect(probe).toHaveBeenCalledOnce();
    finish();
    expect(new Set(await Promise.all(answers))).toEqual(new Set([true]));
  });

  it("still answers, without starting more, if a probe never stops", async () => {
    const probe = vi.fn(() => new Promise(() => {}));
    const isReady = createReadinessProbe(probe, 10, 1);
    for (let call = 0; call < 3; call += 1) expect(await isReady(call * 60_000)).toBe(false);
    expect(probe).toHaveBeenCalledOnce();
  }, 2_000);

  it("runs one probe for many callers", async () => {
    const probe = vi.fn(async () => undefined);
    const isReady = createReadinessProbe(probe, 100, 1_000);
    await Promise.all(Array.from({ length: 50 }, (_, index) => isReady(index)));
    expect(probe).toHaveBeenCalledOnce();
  });
});
