import { db } from "@/db/client";
import {
  activity,
  memberLifecycleTransition,
  positionAppointment,
  projectMembership,
  teamMembership,
  teamMembershipPeriod,
  teamRolePeriod,
} from "@/db/schema";
import { setTeamAccess } from "@/lib/authz/team-admin";
import { progressionAuditClass } from "@/lib/progression/audit";
import { ProgressionRuleError } from "@/lib/progression/errors";
import {
  correctPeriod,
  deletePeriodInError,
  recordMembershipPeriod,
  recordRolePeriod,
} from "@/lib/progression/history";
import {
  correctLifecycleTransition,
  deleteLifecycleTransitionInError,
  recordLifecycleTransition,
  setMemberProfile,
} from "@/lib/progression/lifecycle";
import {
  archivePosition,
  correctAppointment,
  createPosition,
  deleteAppointmentInError,
  recordAppointment,
  updatePosition,
} from "@/lib/progression/positions";
import { getPositionHistory } from "@/lib/progression/read";
import { WorkspaceAccessError, saveProject, saveTeam } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addPerson, assertHistoryMatchesLive } from "./helpers/progression";

const semester = (prefix: string, year: number, season: string) => ({
  [`${prefix}Precision`]: "semester",
  [`${prefix}Year`]: String(year),
  [`${prefix}Season`]: season,
});
const day = (prefix: string, date: string) => ({
  [`${prefix}Precision`]: "day",
  [`${prefix}Date`]: date,
});
const ended = (fields: Record<string, string>) => ({ endState: "ended", ...fields });

let admin: string;
let leader: string;
let plain: string;
let target: string;
let teamId: string;

beforeEach(async () => {
  await resetDb();
  admin = await addPerson("Admin", "administrator");
  leader = await addPerson("Leader", "leadership");
  plain = await addPerson("Plain");
  target = await addPerson("Target");
  teamId = await saveTeam(admin, { name: "Research", slug: "research", description: "" });
});

describe("manual membership history", () => {
  const fall24ToSpring25 = {
    scope: "team",
    scopeId: "",
    memberId: "",
    ...semester("start", 2024, "fall"),
    ...ended(semester("end", 2025, "spring")),
  };

  it("only administrators record history, and manual history never touches live access", async () => {
    const input = { ...fall24ToSpring25, scopeId: teamId, memberId: target, role: "member" };
    for (const actor of [leader, plain])
      await expect(recordMembershipPeriod(actor, input)).rejects.toBeInstanceOf(
        WorkspaceAccessError,
      );
    await recordMembershipPeriod(admin, input);
    expect(await db.select().from(teamMembership)).toEqual([]);
    expect(await db.select().from(teamRolePeriod)).toHaveLength(1);
    await assertHistoryMatchesLive();
  });

  it("rejects definite overlaps and manual ongoing periods; accepts uncertain overlaps", async () => {
    const base = { ...fall24ToSpring25, scopeId: teamId, memberId: target };
    await recordMembershipPeriod(admin, {
      ...base,
      ...semester("start", 2023, "fall"),
      ...ended(semester("end", 2025, "spring")),
    });
    await expect(
      recordMembershipPeriod(admin, {
        ...base,
        ...day("start", "2024-02-01"),
        ...ended(day("end", "2024-03-01")),
      }),
    ).rejects.toThrow(/definitely overlaps/);
    // Shares only the Spring 2025 window with the first period: possible, not certain.
    await recordMembershipPeriod(admin, {
      ...base,
      ...semester("start", 2025, "spring"),
      ...ended(semester("end", 2025, "fall")),
    });
    await expect(
      recordMembershipPeriod(admin, {
        ...base,
        ...semester("start", 2019, "fall"),
        endState: "ongoing",
      }),
    ).rejects.toThrow(/must have ended/);
    await expect(
      recordMembershipPeriod(admin, {
        ...base,
        ...day("start", "2020-05-02"),
        ...ended(day("end", "2020-05-01")),
      }),
    ).rejects.toThrow(/before the start/);
  });

  it("keeps role periods inside their membership period", async () => {
    const periodId = await recordMembershipPeriod(admin, {
      ...fall24ToSpring25,
      scopeId: teamId,
      memberId: target,
    });
    await expect(
      recordRolePeriod(admin, {
        scope: "team",
        periodId,
        role: "lead",
        ...day("start", "2024-01-05"),
        ...ended(day("end", "2024-10-01")),
      }),
    ).rejects.toThrow(/start before/);
    await expect(
      recordRolePeriod(admin, {
        scope: "team",
        periodId,
        role: "lead",
        ...day("start", "2024-10-01"),
        ...ended(day("end", "2025-07-01")),
      }),
    ).rejects.toThrow(/end after/);
    await recordRolePeriod(admin, {
      scope: "team",
      periodId,
      role: "lead",
      ...day("start", "2024-10-01"),
      ...ended(semester("end", 2025, "spring")),
    });
  });

  it("limits corrections of live-backed and captured rows; fills an unknown migration-style start", async () => {
    await setTeamAccess(admin, target, teamId, "member");
    const [live] = await db.select().from(teamMembershipPeriod);
    if (!live) throw Error("fixture");
    await expect(
      correctPeriod(admin, {
        scope: "team",
        kind: "period",
        id: live.id,
        ...semester("start", 2024, "fall"),
      }),
    ).rejects.toThrow(/Exact captured times/);
    await expect(
      correctPeriod(admin, {
        scope: "team",
        kind: "period",
        id: live.id,
        ...ended(day("end", "2027-01-01")),
      }),
    ).rejects.toThrow(/live access changes/);
    // A row written outside the supported writers self-heals with an unknown start that can be filled in.
    const other = await addPerson("Other");
    await db.insert(teamMembership).values({ memberId: other, teamId, role: "member" });
    await setTeamAccess(admin, other, teamId, "lead");
    const [healed] = await db
      .select()
      .from(teamMembershipPeriod)
      .where(eq(teamMembershipPeriod.memberId, other));
    if (!healed) throw Error("fixture");
    await correctPeriod(admin, {
      scope: "team",
      kind: "period",
      id: healed.id,
      ...semester("start", 2024, "fall"),
    });
    const [after] = await db
      .select()
      .from(teamMembershipPeriod)
      .where(eq(teamMembershipPeriod.id, healed.id));
    expect([
      after?.startPrecision,
      after?.source,
      after?.recordedBy,
      after?.correctedBy,
      after?.endState,
    ]).toEqual(["semester", "live", admin, admin, "ongoing"]);
    await assertHistoryMatchesLive();
  });

  it("deletes only manual rows in error and keeps the deletion traceable", async () => {
    await setTeamAccess(admin, target, teamId, "member");
    const [live] = await db.select().from(teamMembershipPeriod);
    await expect(
      deletePeriodInError(admin, { scope: "team", kind: "period", id: live?.id }),
    ).rejects.toThrow(/Only manually recorded/);
    const manual = await recordMembershipPeriod(admin, {
      ...fall24ToSpring25,
      scopeId: teamId,
      memberId: target,
      role: "member",
    });
    await deletePeriodInError(admin, { scope: "team", kind: "period", id: manual });
    const audits = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "history.team.period_deleted_in_error"));
    expect(audits[0]?.payload.changes?.periodId).toEqual({ previous: manual, next: null });
    expect(audits[0]?.payload.changes?.start?.previous).toBe("semester:2024-fall");
    expect(
      await db
        .select()
        .from(activity)
        .where(eq(activity.verb, "history.team.role_deleted_in_error")),
    ).toHaveLength(1);
    await assertHistoryMatchesLive();
  });

  it("records project history under the project and leaves live project access untouched", async () => {
    const projectId = await saveProject(admin, {
      name: "P",
      description: "",
      teamId,
      type: "research",
      status: "active",
      dueDate: "",
    });
    await recordMembershipPeriod(admin, {
      scope: "project",
      scopeId: projectId,
      memberId: target,
      role: "contributor",
      ...semester("start", 2024, "fall"),
      ...ended(semester("end", 2025, "spring")),
    });
    expect(
      await db.select().from(projectMembership).where(eq(projectMembership.memberId, target)),
    ).toEqual([]);
    const [audit] = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "history.project.period_recorded"));
    expect([audit?.subjectType, audit?.subjectId]).toEqual(["project", projectId]);
  });
});

describe("positions and appointments", () => {
  const ongoingUnknown = { startPrecision: "unknown", endState: "ongoing" };

  it("keeps historical titles across renames and enforces current seats regardless of known starts", async () => {
    const positionId = await createPosition(admin, {
      title: "Research Lead",
      teamId,
      seatLimit: "1",
    });
    await recordAppointment(admin, { positionId, memberId: target, ...ongoingUnknown });
    await updatePosition(admin, { id: positionId, title: "Head of Research", seatLimit: "1" });
    const [appointment] = await db.select().from(positionAppointment);
    expect(appointment?.titleAtAppointment).toBe("Research Lead");
    await expect(
      recordAppointment(admin, { positionId, memberId: plain, ...ongoingUnknown }),
    ).rejects.toThrow(/currently filled/);
    await updatePosition(admin, { id: positionId, title: "Head of Research", seatLimit: "2" });
    await recordAppointment(admin, { positionId, memberId: plain, ...ongoingUnknown });
    await expect(
      updatePosition(admin, { id: positionId, title: "Head of Research", seatLimit: "1" }),
    ).rejects.toThrow(/More current holders/);
  });

  it("supports unlimited seats and rejects definite historical over-limit overlaps only", async () => {
    const unlimited = await createPosition(admin, { title: "Mentor", seatLimit: "" });
    for (const memberId of [target, plain, leader])
      await recordAppointment(admin, { positionId: unlimited, memberId, ...ongoingUnknown });

    const president = await createPosition(admin, { title: "President", seatLimit: "1" });
    await recordAppointment(admin, {
      positionId: president,
      memberId: target,
      ...semester("start", 2023, "fall"),
      ...ended(semester("end", 2024, "fall")), // certain core: Jan 1 – Aug 16, 2024
    });
    await expect(
      recordAppointment(admin, {
        positionId: president,
        memberId: plain,
        ...day("start", "2024-01-10"),
        ...ended(day("end", "2024-02-10")),
      }),
    ).rejects.toThrow(/exceed the seat limit/);
    // Fall 2024 – Spring 2025 only possibly overlaps the predecessor: accepted and labelled uncertain.
    await recordAppointment(admin, {
      positionId: president,
      memberId: plain,
      ...semester("start", 2024, "fall"),
      ...ended(semester("end", 2025, "spring")),
    });
    const history = await getPositionHistory(plain, president);
    expect(history.appointments.map((a) => a.uncertainOverlap)).toEqual([true, true]);
  });

  it("archived positions keep appointments and reject new ones; corrections and deletions are audited", async () => {
    const positionId = await createPosition(admin, { title: "Treasurer", seatLimit: "1" });
    const appointmentId = await recordAppointment(admin, {
      positionId,
      memberId: target,
      ...semester("start", 2024, "fall"),
      ...ended(semester("end", 2025, "spring")),
    });
    await archivePosition(admin, positionId);
    await expect(
      recordAppointment(admin, { positionId, memberId: plain, ...ongoingUnknown }),
    ).rejects.toThrow(/Archived/);
    await correctAppointment(admin, {
      id: appointmentId,
      title: "Treasurer (interim)",
      ...semester("start", 2024, "fall"),
      ...ended(day("end", "2025-04-30")),
    });
    expect(await db.select().from(positionAppointment)).toHaveLength(1);
    await deleteAppointmentInError(admin, appointmentId);
    expect(await db.select().from(positionAppointment)).toHaveLength(0);
    const verbs = (await db.select({ verb: activity.verb }).from(activity)).map((row) => row.verb);
    expect(verbs).toEqual(
      expect.arrayContaining([
        "position.created",
        "position.archived",
        "history.appointment.recorded",
        "history.appointment.corrected",
        "history.appointment.deleted_in_error",
      ]),
    );
    expect(JSON.stringify(await db.select().from(activity))).not.toContain("Treasurer");
  });
});

describe("lifecycle and profile", () => {
  const record = (stage: string, fields: Record<string, string>) =>
    recordLifecycleTransition(admin, { memberId: target, stage, ...fields });

  it("validates against chronological neighbours, allows reactivation and rejects ambiguity", async () => {
    await record("new", semester("effective", 2023, "fall"));
    await record("inactive", semester("effective", 2025, "spring"));
    await expect(record("inactive", semester("effective", 2024, "fall"))).rejects.toThrow(/differ/);
    await record("active", semester("effective", 2024, "spring"));
    await record("active", semester("effective", 2025, "fall")); // reactivation
    await expect(record("new", semester("effective", 2026, "spring"))).rejects.toThrow(/first/);
    await expect(record("alumni", day("effective", "2025-09-10"))).rejects.toThrow(/more precise/);
    await record("alumni", day("effective", "2026-05-15"));
    await expect(
      recordLifecycleTransition(admin, {
        memberId: target,
        stage: "alumni",
        effectivePrecision: "unknown",
      }),
    ).rejects.toThrow(ProgressionRuleError);
    for (const actor of [leader, plain, target])
      await expect(
        recordLifecycleTransition(actor, {
          memberId: target,
          stage: "active",
          ...semester("effective", 2027, "spring"),
        }),
      ).rejects.toBeInstanceOf(WorkspaceAccessError);
  });

  it("re-validates the whole sequence on correction and deletion", async () => {
    await record("active", semester("effective", 2024, "spring"));
    const inactive = await record("inactive", semester("effective", 2024, "fall"));
    await record("active", semester("effective", 2025, "spring"));
    await expect(deleteLifecycleTransitionInError(admin, inactive)).rejects.toThrow(/differ/);
    await correctLifecycleTransition(admin, {
      id: inactive,
      stage: "inactive",
      ...day("effective", "2024-10-01"),
    });
    expect(await db.select().from(memberLifecycleTransition)).toHaveLength(3);
  });

  it("stores cohort and graduation pairs and audits field names only", async () => {
    await expect(
      setMemberProfile(admin, { memberId: target, cohortYear: "2023", cohortSeason: "" }),
    ).rejects.toThrow(/both/);
    await setMemberProfile(admin, {
      memberId: target,
      cohortYear: "2023",
      cohortSeason: "fall",
      graduationYear: "2027",
      graduationSeason: "spring",
    });
    const [audit] = await db
      .select()
      .from(activity)
      .where(eq(activity.verb, "personal.profile.updated"));
    expect(audit?.payload.fields).toEqual(["cohort", "expectedGraduation"]);
    expect(JSON.stringify(audit?.payload)).not.toMatch(/2023|2027/);
    await expect(setMemberProfile(plain, { memberId: target })).rejects.toBeInstanceOf(
      WorkspaceAccessError,
    );
  });
});

describe("audit visibility classes", () => {
  it("classifies every progression verb written by the services and fails closed", async () => {
    await setTeamAccess(admin, target, teamId, "lead");
    const positionId = await createPosition(admin, { title: "Secretary", seatLimit: "1" });
    await recordAppointment(admin, {
      positionId,
      memberId: target,
      startPrecision: "unknown",
      endState: "ongoing",
    });
    await recordLifecycleTransition(admin, {
      memberId: target,
      stage: "active",
      ...semester("effective", 2024, "fall"),
    });
    await setMemberProfile(admin, { memberId: target, cohortYear: "2024", cohortSeason: "fall" });
    const rows = await db
      .select({ subjectType: activity.subjectType, verb: activity.verb })
      .from(activity);
    const classes = Object.fromEntries(
      rows.map((row) => [row.verb, progressionAuditClass(row.subjectType, row.verb)]),
    );
    expect(classes).toMatchObject({
      "history.team.membership_changed": "organizational",
      "position.created": "organizational",
      "history.appointment.recorded": "organizational",
      "personal.lifecycle.recorded": "personal",
      "personal.profile.updated": "personal",
    });
    expect(progressionAuditClass("project", "history.project.period_recorded")).toBe("project");
    expect(progressionAuditClass("member", "account.archived")).toBe("administrative");
    expect(progressionAuditClass("member", "personal.unknown_new_verb")).toBe("administrative");
    expect(progressionAuditClass("project", "history.team.membership_changed")).toBe(
      "administrative",
    );
    expect(progressionAuditClass("member", "history.mystery")).toBe("administrative");
    expect(progressionAuditClass("task", "status_changed")).toBeNull();
  });
});
