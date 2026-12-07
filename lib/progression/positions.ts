import { db } from "@/db/client";
import { position, positionAppointment } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { eq, sql } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";
import { lockMember, lockPosition, requireManager, requireTeam, withIntegrity } from "./locks";
import {
  INTERVAL_SELECT,
  type StoredInterval,
  asInterval,
  insertRow,
  intervalValues,
  updateRow,
} from "./rows";
import {
  type Interval,
  type Range,
  boundaryCode,
  certainCore,
  isConsistent,
  parseBoundary,
  parseEnd,
  relation,
} from "./temporal";

/** Position catalog and appointments (spec sections 3 and 4.3). Titles are not copied into audits. */
type AppointmentRow = StoredInterval & {
  positionId: string;
  memberId: string;
  titleAtAppointment: string;
};

const uuid = z.string().uuid();
const title = z.string().trim().min(1, "Enter a title.").max(120);
const seatLimit = z.preprocess(
  (value) => (value === "" || value === undefined || value === null ? null : value),
  z.coerce.number().int().min(1).max(100).nullable(),
);

async function loadAppointments(tx: PolicyTransaction, positionId: string) {
  return (
    await tx.execute<AppointmentRow>(sql`
      select id, position_id as "positionId", member_id as "memberId",
        title_at_appointment as "titleAtAppointment", ${INTERVAL_SELECT}
      from position_appointment where position_id = ${positionId} for update`)
  ).rows;
}

/** Maximum number of appointments certainly holding the seat at one moment within `window`. */
function maxCertainOccupancy(window: Range | null, others: AppointmentRow[]): number {
  const cores = others
    .map((row) => certainCore(asInterval(row)))
    .filter((core): core is Range => core !== null && core !== "empty");
  const clipped = window
    ? cores
        .map((core) => ({
          lower: core.lower > window.lower ? core.lower : window.lower,
          upper:
            core.upper === null
              ? window.upper
              : window.upper === null || core.upper < window.upper
                ? core.upper
                : window.upper,
        }))
        .filter((core) => core.upper === null || core.lower < core.upper)
    : cores;
  const events = clipped.flatMap((core) => [
    { at: core.lower.getTime(), delta: 1 },
    ...(core.upper ? [{ at: core.upper.getTime(), delta: -1 }] : []),
  ]);
  events.sort((a, b) => a.at - b.at || a.delta - b.delta);
  let depth = 0;
  let max = 0;
  for (const event of events) {
    depth += event.delta;
    max = Math.max(max, depth);
  }
  return max;
}

/**
 * Seat rules under the position lock. Current occupancy counts every ongoing appointment whether or
 * not its start is known. Historically, a definite over-limit overlap is rejected; uncertain
 * overlaps are allowed (and labelled by read models).
 */
function assertSeats(limit: number | null, candidate: Interval | null, others: AppointmentRow[]) {
  if (limit === null) return;
  const ongoing = others.filter((row) => row.endState === "ongoing").length;
  if (candidate?.end.state === "ongoing" && ongoing + 1 > limit)
    throw new ProgressionRuleError("Every seat for this position is currently filled.");
  if (!candidate) {
    if (ongoing > limit)
      throw new ProgressionRuleError("More current holders than this seat limit.");
    if (maxCertainOccupancy(null, others) > limit)
      throw new ProgressionRuleError("Recorded history exceeds this seat limit.");
    return;
  }
  const core = certainCore(candidate);
  if (core === null || core === "empty") return;
  if (maxCertainOccupancy(core, others) + 1 > limit)
    throw new ProgressionRuleError("This appointment would exceed the seat limit for that time.");
}

const positionInput = z.object({
  title,
  teamId: z
    .union([z.literal(""), uuid])
    .optional()
    .default(""),
  seatLimit,
});

export async function createPosition(actorId: string, input: Record<string, unknown>) {
  const data = positionInput.parse(input);
  return db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    if (data.teamId) await requireTeam(tx, data.teamId);
    const [created] = await withIntegrity(() =>
      tx
        .insert(position)
        .values({
          title: data.title,
          teamId: data.teamId || null,
          seatLimit: data.seatLimit,
          createdBy: actorId,
        })
        .returning({ id: position.id }),
    );
    if (!created) throw new Error("Position insert returned no row");
    await recordWorkspaceActivity(
      tx,
      actorId,
      "position",
      created.id,
      "position.created",
      {
        teamId: { previous: null, next: data.teamId || null },
        seatLimit: {
          previous: null,
          next: data.seatLimit === null ? "unlimited" : String(data.seatLimit),
        },
      },
      ["title"],
    );
    return created.id;
  });
}

export async function updatePosition(actorId: string, input: Record<string, unknown>) {
  const data = z.object({ id: uuid, title, seatLimit }).parse(input);
  await db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    const current = await lockPosition(tx, data.id);
    await requireManager(tx, actorId);
    if (current.archivedAt) throw new ProgressionRuleError("Archived positions cannot be changed.");
    assertSeats(data.seatLimit, null, await loadAppointments(tx, data.id));
    await withIntegrity(() =>
      tx
        .update(position)
        .set({ title: data.title, seatLimit: data.seatLimit, updatedAt: new Date() })
        .where(eq(position.id, data.id)),
    );
    const code = (value: number | null) => (value === null ? "unlimited" : String(value));
    await recordWorkspaceActivity(
      tx,
      actorId,
      "position",
      data.id,
      "position.updated",
      current.seatLimit === data.seatLimit
        ? {}
        : { seatLimit: { previous: code(current.seatLimit), next: code(data.seatLimit) } },
      current.title === data.title ? [] : ["title"],
    );
  });
}

export async function archivePosition(actorId: string, id: string) {
  uuid.parse(id);
  await db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    const current = await lockPosition(tx, id);
    if (current.archivedAt) return;
    await tx
      .update(position)
      .set({ archivedAt: new Date(), updatedAt: new Date() })
      .where(eq(position.id, id));
    await recordWorkspaceActivity(tx, actorId, "position", id, "position.archived", {
      archived: { previous: "false", next: "true" },
    });
  });
}

function parseAppointmentInterval(input: Record<string, unknown>): Interval {
  const interval: Interval = { start: parseBoundary(input, "start"), end: parseEnd(input, true) };
  if (!isConsistent(interval))
    throw new ProgressionRuleError("The end must not be before the start.");
  return interval;
}

function assertNoSelfOverlap(candidate: Interval, memberId: string, others: AppointmentRow[]) {
  if (
    others.some(
      (row) => row.memberId === memberId && relation(candidate, asInterval(row)) === "definite",
    )
  )
    throw new ProgressionRuleError("This member already holds this position during that time.");
}

export async function recordAppointment(actorId: string, input: Record<string, unknown>) {
  const data = z
    .object({
      positionId: uuid,
      memberId: uuid,
      title: z.string().trim().max(120).optional().default(""),
    })
    .parse(input);
  const interval = parseAppointmentInterval(input);
  return db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    const target = await lockPosition(tx, data.positionId);
    await lockMember(tx, data.memberId);
    await requireManager(tx, actorId);
    if (target.archivedAt)
      throw new ProgressionRuleError("Archived positions cannot receive new appointments.");
    const others = await loadAppointments(tx, data.positionId);
    assertNoSelfOverlap(interval, data.memberId, others);
    assertSeats(target.seatLimit, interval, others);
    const snapshot = data.title || target.title;
    const id = await withIntegrity(() =>
      insertRow(tx, "position_appointment", [
        ["position_id", sql`${data.positionId}::uuid`],
        ["member_id", sql`${data.memberId}::uuid`],
        ["title_at_appointment", sql`${snapshot}`],
        ...intervalValues(interval),
        ["source", sql`'manual'::history_source`],
        ["recorded_by", sql`${actorId}::uuid`],
      ]),
    );
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      data.memberId,
      "history.appointment.recorded",
      {
        appointmentId: { previous: null, next: id },
        positionId: { previous: null, next: data.positionId },
        start: { previous: null, next: boundaryCode(interval.start) },
        end: { previous: null, next: boundaryCode(interval.end) },
      },
    );
    return id;
  });
}

async function findAppointment(id: string) {
  const [row] = await db
    .select({ positionId: positionAppointment.positionId, memberId: positionAppointment.memberId })
    .from(positionAppointment)
    .where(eq(positionAppointment.id, id));
  if (!row) throw new WorkspaceAccessError();
  return row;
}

/** Corrects boundaries and the title snapshot. Archived positions keep their history editable. */
export async function correctAppointment(actorId: string, input: Record<string, unknown>) {
  const data = z.object({ id: uuid, title: z.string().trim().min(1).max(120) }).parse(input);
  const interval = parseAppointmentInterval(input);
  const owner = await findAppointment(data.id);
  await db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    const target = await lockPosition(tx, owner.positionId);
    await lockMember(tx, owner.memberId);
    await requireManager(tx, actorId);
    const all = await loadAppointments(tx, owner.positionId);
    const current = all.find((row) => row.id === data.id);
    if (!current) throw new WorkspaceAccessError();
    const others = all.filter((row) => row.id !== data.id);
    assertNoSelfOverlap(interval, owner.memberId, others);
    const before = asInterval(current);
    // Becoming ongoing again is a new current occupancy and must respect the seat limit.
    if (target.archivedAt && interval.end.state === "ongoing" && before.end.state !== "ongoing")
      throw new ProgressionRuleError("Archived positions cannot receive current holders.");
    assertSeats(target.seatLimit, interval, others);
    await withIntegrity(() =>
      updateRow(tx, "position_appointment", data.id, [
        ["title_at_appointment", sql`${data.title}`],
        ...intervalValues(interval),
        ["corrected_by", sql`${actorId}::uuid`],
        ["corrected_at", sql`now()`],
      ]),
    );
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      owner.memberId,
      "history.appointment.corrected",
      {
        appointmentId: { previous: data.id, next: data.id },
        start: { previous: boundaryCode(before.start), next: boundaryCode(interval.start) },
        end: { previous: boundaryCode(before.end), next: boundaryCode(interval.end) },
      },
      current.titleAtAppointment === data.title ? [] : ["titleAtAppointment"],
    );
  });
}

export async function deleteAppointmentInError(actorId: string, id: string) {
  uuid.parse(id);
  const owner = await findAppointment(id);
  await db.transaction(async (tx) => {
    await requireManager(tx, actorId);
    await lockPosition(tx, owner.positionId);
    await lockMember(tx, owner.memberId);
    await requireManager(tx, actorId);
    const current = (await loadAppointments(tx, owner.positionId)).find((row) => row.id === id);
    if (!current) throw new WorkspaceAccessError();
    await tx.delete(positionAppointment).where(eq(positionAppointment.id, id));
    const interval = asInterval(current);
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      owner.memberId,
      "history.appointment.deleted_in_error",
      {
        appointmentId: { previous: id, next: null },
        positionId: { previous: owner.positionId, next: null },
        start: { previous: boundaryCode(interval.start), next: null },
        end: { previous: boundaryCode(interval.end), next: null },
      },
    );
  });
}
