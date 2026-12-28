import { db } from "@/db/client";
import {
  activity,
  externalContact,
  member,
  opportunity,
  organization,
  person,
  session,
  team,
  walletIdentity,
  workspaceMeeting,
} from "@/db/schema";
import { listDevices, revokeDevice } from "@/lib/auth/devices";
import { createSession } from "@/lib/auth/session";
import { setTeamAccess } from "@/lib/authz/team-admin";
import {
  CrmAccessError,
  CrmInvalidContactError,
  CrmNotFoundError,
  archiveContact,
  archiveOpportunity,
  createContact,
  createOpportunity,
  createOrganization,
  recordFollowUp,
  setMainContact,
  updateOpportunity,
} from "@/lib/crm/service";
import {
  MeetingRuleError,
  addMeetingNote,
  finishMeeting,
  saveBoardMeeting,
} from "@/lib/meetings/service";
import { ProfileInputError, renameSelf } from "@/lib/members/profile";
import { finishedThisWeek } from "@/lib/workspace/momentum";
import { executeProjectCommand, listMilestoneProgress } from "@/lib/workspace/project-execution";
import { saveProject, saveTask, setTaskStatus } from "@/lib/workspace/service";
import { desc, eq } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";

async function addMember(
  displayName: string,
  orgPermission: "administrator" | "member" = "member",
) {
  const [identity] = await db.insert(person).values({ kind: "member" }).returning();
  if (!identity) throw new Error("Missing synthetic identity");
  await db.insert(member).values({ personId: identity.id, displayName, orgPermission });
  return identity.id;
}
const latest = async (subjectId: string) =>
  (
    await db
      .select()
      .from(activity)
      .where(eq(activity.subjectId, subjectId))
      .orderBy(desc(activity.occurredAt))
      .limit(1)
  )[0];

let admin: string;
let other: string;
beforeEach(async () => {
  await resetDb();
  admin = await addMember("Synthetic administrator", "administrator");
  other = await addMember("Synthetic member");
});

describe("deal next step, follow-ups and main contact", () => {
  let organizationId: string;
  let dealId: string;
  beforeEach(async () => {
    organizationId = await createOrganization(admin, {
      name: "Synthetic partner",
      description: "",
      website: null,
    });
    dealId = await createOpportunity(admin, organizationId, {
      title: "Synthetic deal",
      description: "",
      kind: "grant",
      nextFollowUp: "2026-01-01",
      nextStep: "Send the budget",
    });
  });
  const deal = async () =>
    (await db.select().from(opportunity).where(eq(opportunity.id, dealId)))[0];
  const contact = (org = organizationId) =>
    createContact(admin, org, { displayName: "Synthetic liaison", email: null, title: null });
  const mainContact = async () =>
    (await db.select().from(organization).where(eq(organization.id, organizationId)))[0]
      ?.mainContactId;

  it("saves a next step and records that it changed, never what it says", async () => {
    const before = await deal();
    if (!before) throw new Error("Missing deal");
    expect(before.nextStep).toBe("Send the budget");
    const { title, description, notes, kind, stage, ownerId, nextFollowUp } = before;
    await updateOpportunity(admin, dealId, {
      title,
      description,
      notes,
      kind,
      stage,
      ownerId,
      nextFollowUp,
      nextStep: "Call the private number",
    });
    expect((await deal())?.nextStep).toBe("Call the private number");
    const entry = await latest(dealId);
    expect(entry?.payload.fields).toEqual(["nextStep"]);
    expect(JSON.stringify(entry)).not.toContain("private number");
  });

  it("records a follow-up with its next date, even when the date is unchanged", async () => {
    await recordFollowUp(admin, dealId, "2026-02-02");
    expect(await deal()).toMatchObject({ nextFollowUp: "2026-02-02", nextStep: "Send the budget" });
    expect(await latest(dealId)).toMatchObject({ actorId: admin, verb: "followed_up" });
    await recordFollowUp(admin, dealId, null);
    expect((await deal())?.nextFollowUp).toBeNull();
  });

  it("refuses follow-ups without write access or on archived deals", async () => {
    await expect(recordFollowUp(other, dealId, null)).rejects.toThrow(CrmAccessError);
    await archiveOpportunity(admin, dealId);
    await expect(recordFollowUp(admin, dealId, null)).rejects.toThrow(CrmNotFoundError);
  });

  it("accepts only an active contact of the same organization as its main contact", async () => {
    const id = await contact();
    await setMainContact(admin, organizationId, id);
    expect(await mainContact()).toBe(id);
    expect((await latest(organizationId))?.payload.fields).toEqual(["mainContactId"]);
    const elsewhere = await createOrganization(admin, {
      name: "Another partner",
      description: "",
      website: null,
    });
    await expect(setMainContact(admin, organizationId, await contact(elsewhere))).rejects.toThrow(
      CrmInvalidContactError,
    );
    await expect(setMainContact(other, organizationId, null)).rejects.toThrow(CrmAccessError);
    expect(await mainContact()).toBe(id);
    await setMainContact(admin, organizationId, null);
    expect(await mainContact()).toBeNull();
  });

  it("clears the main contact when that person is archived", async () => {
    const id = await contact();
    await setMainContact(admin, organizationId, id);
    await archiveContact(admin, id);
    expect(await mainContact()).toBeNull();
    await expect(setMainContact(admin, organizationId, id)).rejects.toThrow(CrmInvalidContactError);
    expect(await db.select().from(externalContact)).toHaveLength(1);
  });
});

describe("own name", () => {
  it("changes only the signed-in person's name, with a record that names no names", async () => {
    await renameSelf(other, "  New   synthetic name ");
    const names = await db.select({ id: member.personId, name: member.displayName }).from(member);
    expect(names).toContainEqual({ id: other, name: "New synthetic name" });
    expect(names).toContainEqual({ id: admin, name: "Synthetic administrator" });
    const entry = await latest(other);
    expect(entry).toMatchObject({ actorId: other, subjectType: "member", verb: "renamed" });
    expect(JSON.stringify(entry)).not.toContain("synthetic name");
    await renameSelf(other, "New synthetic name");
    expect(await db.select().from(activity)).toHaveLength(1);
  });

  it("refuses empty, long and invisible names, and archived members", async () => {
    for (const name of ["", "   ", "x".repeat(121), "\u200b\u202e"])
      await expect(renameSelf(other, name)).rejects.toThrow(ProfileInputError);
    await db.update(member).set({ archivedAt: new Date() }).where(eq(member.personId, other));
    await expect(renameSelf(other, "Someone")).rejects.toThrow();
    expect(await db.select().from(activity)).toHaveLength(0);
  });
});

describe("devices", () => {
  const cookieStore = { set: vi.fn() };
  const signIn = async (memberId: string, address: string, agent: string) => {
    const [wallet] = await db
      .insert(walletIdentity)
      .values({ memberId, address })
      .onConflictDoUpdate({ target: walletIdentity.address, set: { memberId } })
      .returning();
    if (!wallet) throw new Error("Missing wallet");
    return createSession(memberId, wallet.id, agent, { cookieStore });
  };
  const MINE = `0x${"a".repeat(40)}`;

  it("lists only my live sessions and never exposes a session id", async () => {
    const mac = "Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/140.0 Safari/537.36";
    const phone = "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0) Version/19.0 Mobile Safari/604.1";
    const here = await signIn(other, MINE, mac);
    const away = await signIn(other, MINE, phone);
    const gone = await signIn(other, MINE, phone);
    await db
      .update(session)
      .set({ expiresAt: new Date(0) })
      .where(eq(session.id, gone.id));
    await signIn(admin, `0x${"b".repeat(40)}`, mac);
    const devices = await listDevices(other, here.id);
    expect(devices).toHaveLength(2);
    expect(devices[0]).toMatchObject({ name: "Chrome on a Mac", current: true });
    expect(devices[1]).toMatchObject({ name: "Safari on an iPhone", current: false });
    for (const secret of [here.id, away.id]) expect(JSON.stringify(devices)).not.toContain(secret);
  });

  it("logs out one of my devices and nobody else's", async () => {
    const here = await signIn(other, MINE, "x");
    const away = await signIn(other, MINE, "y");
    const [, target] = await listDevices(other, here.id);
    if (!target) throw new Error("Missing device");
    expect(await revokeDevice(admin, target.key)).toBe(false);
    expect(await revokeDevice(other, away.id)).toBe(false);
    expect(await db.select().from(session)).toHaveLength(2);
    expect(await revokeDevice(other, target.key)).toBe(true);
    expect((await db.select().from(session)).map((row) => row.id)).toEqual([here.id]);
  });
});

describe("weekly chain", () => {
  it("counts each finished task and follow-up once, for the person who did it", async () => {
    const [education] = await db
      .insert(team)
      .values({ name: "Education", slug: "education" })
      .returning();
    if (!education) throw new Error("Missing team");
    await setTeamAccess(admin, other, education.id, "member");
    const projectId = await saveProject(admin, {
      name: "Synthetic project",
      teamId: education.id,
      description: "",
      type: "education",
      status: "active",
      dueDate: "",
    });
    const task = (title: string) =>
      saveTask(admin, {
        projectId,
        title,
        description: "",
        meetingId: "",
        assigneeId: admin,
        status: "todo",
        priority: "high",
        dueDate: "",
      });
    const [kept, reopened] = [await task("Kept"), await task("Reopened")];
    for (const status of ["done", "todo", "done"]) await setTaskStatus(admin, kept, status);
    for (const status of ["done", "todo"]) await setTaskStatus(admin, reopened, status);
    const organizationId = await createOrganization(admin, {
      name: "Synthetic partner",
      description: "",
      website: null,
    });
    const deal = await createOpportunity(admin, organizationId, {
      title: "Synthetic deal",
      description: "",
      kind: "grant",
      nextFollowUp: null,
    });
    await recordFollowUp(admin, deal, null);
    await recordFollowUp(admin, deal, null);
    expect(await finishedThisWeek(admin)).toBe(2);
    expect(await finishedThisWeek(other)).toBe(0);
    await db.update(activity).set({ occurredAt: new Date(Date.now() - 8 * 86_400_000) });
    expect(await finishedThisWeek(admin)).toBe(0);
  });
});

describe("running a meeting", () => {
  let meetingId: string;
  const board = async (status = "scheduled") =>
    saveBoardMeeting(admin, {
      title: "Synthetic board meeting",
      heldAt: "2026-12-01T18:00:00Z",
      agenda: "Sponsors",
      notes: "First line",
      status,
      minutesUrl: "",
      minutesSectionUrl: "",
    });
  const meeting = async () =>
    (await db.select().from(workspaceMeeting).where(eq(workspaceMeeting.id, meetingId)))[0];
  beforeEach(async () => {
    meetingId = await board();
  });

  it("adds lines without losing anyone's, and records no note text", async () => {
    await Promise.all([
      addMeetingNote(admin, meetingId, "Private one"),
      addMeetingNote(admin, meetingId, "  Private two  "),
    ]);
    const lines = (await meeting())?.notes.split("\n") ?? [];
    expect(lines[0]).toBe("First line");
    expect(lines.slice(1).sort()).toEqual(["Private one", "Private two"]);
    const entry = await latest(meetingId);
    expect(entry).toMatchObject({ verb: "updated", payload: { fields: ["notes"] } });
    expect(JSON.stringify(entry)).not.toContain("Private");
  });

  it("refuses empty or oversized notes, and people who cannot manage the meeting", async () => {
    await expect(addMeetingNote(admin, meetingId, "  ")).rejects.toThrow();
    await expect(addMeetingNote(admin, meetingId, "x".repeat(11_995))).rejects.toThrow(
      MeetingRuleError,
    );
    await expect(addMeetingNote(other, meetingId, "Hello")).rejects.toThrow();
    await expect(finishMeeting(other, meetingId)).rejects.toThrow();
    expect((await meeting())?.notes).toBe("First line");
  });

  it("finishes a scheduled board meeting once, and leaves a cancelled one alone", async () => {
    await finishMeeting(admin, meetingId);
    await finishMeeting(admin, meetingId);
    expect((await meeting())?.status).toBe("held");
    const entries = await db.select().from(activity).where(eq(activity.subjectId, meetingId));
    expect(entries.filter((entry) => entry.payload.changes?.status?.next === "held")).toHaveLength(
      1,
    );
    meetingId = await board("cancelled");
    await expect(finishMeeting(admin, meetingId)).rejects.toThrow(MeetingRuleError);
  });
});

describe("milestone progress", () => {
  it("lists milestones only for projects the reader can open", async () => {
    const [education] = await db
      .insert(team)
      .values({ name: "Education", slug: "education" })
      .returning();
    if (!education) throw new Error("Missing team");
    const projectId = await saveProject(admin, {
      name: "Synthetic project",
      teamId: education.id,
      description: "",
      type: "education",
      status: "active",
      dueDate: "",
    });
    for (const title of ["Plan", "Build"])
      await executeProjectCommand(admin, {
        operation: "create_milestone",
        projectId,
        title,
        description: "",
        targetDate: "",
      });
    const progress = await listMilestoneProgress(admin);
    expect(progress.get(projectId)?.map((row) => [row.title, row.status])).toEqual([
      ["Plan", "planned"],
      ["Build", "planned"],
    ]);
    expect((await listMilestoneProgress(other)).size).toBe(0);
  });
});
