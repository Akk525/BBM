import AccessReviewPage from "@/app/admin/access-review/page";
import AdminPositionsPage from "@/app/admin/positions/page";
import MemberProfilePage from "@/app/people/[memberId]/page";
import PeoplePage from "@/app/people/page";
import PositionHistoryPage from "@/app/people/positions/[positionId]/page";
import PositionsPage from "@/app/people/positions/page";
import { progressionAction } from "@/app/progression-actions";
import { db } from "@/db/client";
import { activity, positionAppointment } from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { archiveMember } from "@/lib/progression/archival";
import { recordLifecycleTransition, setMemberProfile } from "@/lib/progression/lifecycle";
import { createPosition, recordAppointment } from "@/lib/progression/positions";
import { saveProject, saveTeam, setProjectMember } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson } from "./helpers/progression";

const auth = vi.hoisted(() => ({ actor: "", origin: "https://workspace.example.com" }));
vi.mock("@/lib/auth/session", async (original) => ({
  ...(await original<typeof import("@/lib/auth/session")>()),
  getSession: async () => (auth.actor ? { memberId: auth.actor } : null),
}));
vi.mock("@/lib/authz/guards", async () => {
  const { resolvePrincipal } = await import("@/lib/authz/policy");
  return {
    requirePagePrincipal: async () => {
      const principal = await resolvePrincipal(auth.actor);
      if (!principal) throw new Error("REDIRECT_LOGIN");
      return principal;
    },
  };
});
vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "workspace.example.com", origin: auth.origin }),
}));
vi.mock("next/navigation", async (original) => ({
  ...(await original<typeof import("next/navigation")>()),
  notFound: () => {
    throw new Error("NOT_FOUND");
  },
  useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

const SECRET = "Confidential acquisition project";
let admin: string;
let leader: string;
let plain: string;
let target: string;
let former: string;
let positionId: string;
let secretProject: string;

const as = (actor: string, page: () => Promise<React.ReactElement>) => {
  auth.actor = actor;
  return page().then((element) => renderToStaticMarkup(element));
};
const profileTabs = async (actor: string, memberId: string) => {
  const html: string[] = [];
  for (const tab of ["overview", "positions", "history", "lifecycle"]) {
    html.push(
      await as(actor, () =>
        MemberProfilePage({
          params: Promise.resolve({ memberId }),
          searchParams: Promise.resolve({ tab }),
        }),
      ),
    );
  }
  return html.join("\n");
};
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
};

beforeEach(async () => {
  await resetDb();
  auth.origin = "https://workspace.example.com";
  admin = await addPerson("Admin", "administrator");
  leader = await addPerson("Leader", "leadership");
  plain = await addPerson("Plain");
  target = await addPerson("Target");
  former = await addPerson("Former president");
  const research = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
  await setTeamAccess(admin, target, research, "member");
  secretProject = await saveProject(admin, {
    name: SECRET,
    description: "",
    teamId: research,
    type: "research",
    status: "active",
    dueDate: "",
  });
  await setProjectMember(admin, secretProject, target, "contributor");
  await recordLifecycleTransition(admin, {
    memberId: target,
    stage: "inactive",
    effectivePrecision: "semester",
    effectiveYear: "2026",
    effectiveSeason: "spring",
  });
  await setMemberProfile(admin, {
    memberId: target,
    graduationYear: "2027",
    graduationSeason: "spring",
  });
  positionId = await createPosition(admin, { title: "President", seatLimit: "1" });
  await recordAppointment(admin, {
    positionId,
    memberId: former,
    startPrecision: "semester",
    startYear: "2023",
    startSeason: "fall",
    endState: "ended",
    endPrecision: "semester",
    endYear: "2024",
    endSeason: "fall",
  });
  await archiveMember(admin, former);
});

describe("Slice 05 member surfaces", () => {
  it("renders the directory views without archived members in the current view", async () => {
    const current = await as(plain, () => PeoplePage({ searchParams: Promise.resolve({}) }));
    const all = await as(plain, () =>
      PeoplePage({ searchParams: Promise.resolve({ view: "everyone" }) }),
    );
    expect(current).toContain("Target");
    expect(current).not.toContain("Former president");
    expect(all).toContain("Former president");
    expect(current).not.toContain('name="lifecycle"');
    expect(all).not.toMatch(/inactive|alumni|archived/i);
    const leaderView = await as(leader, () => PeoplePage({ searchParams: Promise.resolve({}) }));
    expect(leaderView).toContain('name="lifecycle"');
  });

  it("renders the directory when peek is repeated in the query string", async () => {
    const html = await as(plain, () =>
      PeoplePage({ searchParams: Promise.resolve({ peek: ["a", "b"] }) }),
    );
    expect(html).toContain("Target");
  });

  it("rejects an unauthorized lifecycle filter without leaking results", async () => {
    const html = await as(plain, () =>
      PeoplePage({ searchParams: Promise.resolve({ lifecycle: "inactive" }) }),
    );
    expect(html).toContain("This filter is not available");
    expect(html).not.toContain("Target");
  });

  it("scopes profile sections by persona and never leaks a hidden project", async () => {
    const plainView = await profileTabs(plain, target);
    expect(plainView).toContain("Vertical history");
    expect(plainView).not.toContain(SECRET);
    expect(plainView).not.toContain(secretProject);
    expect(plainView).not.toMatch(/Lifecycle|Expected graduation|Inactive|2027/);
    expect(plainView).not.toContain("Archive account");
    expect(plainView).not.toContain("Add vertical history");
    expect(plainView).not.toContain(`href="/people/${target}?tab=lifecycle"`);

    const selfView = await profileTabs(target, target);
    expect(selfView).toContain(SECRET);
    expect(selfView).toContain("Spring 2027");
    expect(selfView).not.toContain("Add lifecycle stage");

    const leaderView = await profileTabs(leader, target);
    expect(leaderView).toContain("Inactive");
    expect(leaderView).not.toContain("Archive account");

    const adminView = await profileTabs(admin, target);
    expect(adminView).toContain("Archive account");
    expect(adminView).toContain("Add vertical history");
    expect(adminView).toContain("Add lifecycle stage");
  });

  it("renders one tab at a time and falls back for unknown or inaccessible tabs", async () => {
    const tab = (actor: string, value: string) =>
      as(actor, () =>
        MemberProfilePage({
          params: Promise.resolve({ memberId: target }),
          searchParams: Promise.resolve({ tab: value }),
        }),
      );
    const overview = await tab(admin, "overview");
    expect(overview).toContain("Current verticals");
    expect(overview).not.toContain("Lifecycle and cohort");
    expect(overview).not.toContain("Add lifecycle stage");
    expect(await tab(admin, "lifecycle")).toContain("Add lifecycle stage");
    const denied = await tab(plain, "lifecycle");
    expect(denied).toContain("Current verticals");
    expect(denied).not.toContain("Lifecycle");
    expect(await tab(plain, "bogus")).toContain("Current verticals");
  });

  it("keeps archived members discoverable in profiles and position history", async () => {
    const profile = await profileTabs(plain, former);
    expect(profile).toContain("Fall 2023 – Fall 2024");
    expect(profile).not.toContain("Archived");
    const history = await as(plain, () =>
      PositionHistoryPage({ params: Promise.resolve({ positionId }) }),
    );
    expect(history).toContain("Former president");
    expect(history).not.toContain("Add appointment");
    const list = await as(plain, () => PositionsPage());
    expect(list).toContain("Vacant");
    expect(list).not.toContain("Former president");
    const adminHistory = await as(admin, () =>
      PositionHistoryPage({ params: Promise.resolve({ positionId }) }),
    );
    expect(adminHistory).toContain("Add appointment");
  });

  it("restricts administration pages to administrators", async () => {
    for (const actor of [leader, plain]) {
      await expect(as(actor, () => AdminPositionsPage())).rejects.toThrow("NOT_FOUND");
      await expect(as(actor, () => AccessReviewPage())).rejects.toThrow("NOT_FOUND");
    }
    const review = await as(admin, () => AccessReviewPage());
    expect(review).toContain("Target");
    expect(review).not.toContain("Former president");
    expect(await as(admin, () => AdminPositionsPage())).toContain("President");
  });

  it("routes commands through the domain services with origin and permission checks", async () => {
    auth.actor = plain;
    const denied = await progressionAction(
      {},
      form({
        operation: "record_appointment",
        positionId,
        memberId: target,
        startPrecision: "unknown",
        endState: "ongoing",
      }),
    );
    expect(denied.error).toMatch(/permission/);
    auth.actor = admin;
    expect(await progressionAction({}, form({ operation: "drop_tables" }))).toEqual({
      error: "You do not have permission to change this record.",
    });
    auth.origin = "https://evil.example.com";
    expect(
      (await progressionAction({}, form({ operation: "archive_position", id: positionId }))).error,
    ).toBeDefined();
    auth.origin = "https://workspace.example.com";
    const ok = await progressionAction(
      {},
      form({
        operation: "record_appointment",
        positionId,
        memberId: target,
        startPrecision: "unknown",
        endState: "ongoing",
      }),
    );
    expect(ok).toEqual({ success: true });
    const rule = await progressionAction(
      {},
      form({
        operation: "record_appointment",
        positionId,
        memberId: plain,
        startPrecision: "unknown",
        endState: "ongoing",
      }),
    );
    expect(rule.error).toMatch(/currently filled/);
    expect(
      await db.select().from(positionAppointment).where(eq(positionAppointment.memberId, target)),
    ).toHaveLength(1);
    expect(JSON.stringify(await db.select().from(activity))).not.toContain(SECRET);
  });
});
