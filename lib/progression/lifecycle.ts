import { db } from "@/db/client";
import { memberLifecycleTransition, memberProfile } from "@/db/schema";
import type { PolicyTransaction } from "@/lib/authz/policy";
import { recordWorkspaceActivity } from "@/lib/workspace/audit";
import { WorkspaceAccessError } from "@/lib/workspace/service";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { ProgressionRuleError } from "./errors";
import { lockMember, requireManager } from "./locks";
import {
  type Boundary,
  boundaryCode,
  definitelyBefore,
  parseBoundary,
  toBoundary,
} from "./temporal";
import { SEASONS, type Season } from "./terms";

/**
 * Descriptive lifecycle (spec section 4.4). Never changes access, never inferred from archival,
 * permissions or graduation. Audits are personal-class (`personal.*`).
 */
export const LIFECYCLE_STAGES = ["new", "active", "inactive", "alumni"] as const;
export type LifecycleStage = (typeof LIFECYCLE_STAGES)[number];
export type Transition = { id: string; stage: LifecycleStage; effective: Boundary };

const uuid = z.string().uuid();
const stage = z.enum(LIFECYCLE_STAGES);

export function transitionOf(row: typeof memberLifecycleTransition.$inferSelect): Transition {
  return {
    id: row.id,
    stage: row.stage,
    effective: toBoundary({
      precision: row.effectivePrecision,
      at: null,
      date: row.effectiveDate,
      year: row.effectiveYear,
      season: row.effectiveSeason,
    }),
  };
}

/**
 * Orders transitions and validates the whole sequence: every pair definitely ordered (otherwise
 * the order is ambiguous and rejected), no stage repeated by its neighbour, and `new` only first.
 */
export function orderTransitions(transitions: Transition[]): Transition[] {
  for (let i = 0; i < transitions.length; i++)
    for (let j = i + 1; j < transitions.length; j++) {
      const a = transitions[i] as Transition;
      const b = transitions[j] as Transition;
      if (
        !definitelyBefore(a.effective, b.effective) &&
        !definitelyBefore(b.effective, a.effective)
      )
        throw new ProgressionRuleError(
          "This date cannot be ordered against another lifecycle change. Enter a more precise date.",
        );
    }
  const ordered = [...transitions].sort((a, b) =>
    definitelyBefore(a.effective, b.effective) ? -1 : 1,
  );
  ordered.forEach((transition, index) => {
    if (transition.stage === "new" && index !== 0)
      throw new ProgressionRuleError("“New” can only be the first lifecycle stage.");
    if (index > 0 && ordered[index - 1]?.stage === transition.stage)
      throw new ProgressionRuleError(
        "A lifecycle change must differ from the stage before and after it.",
      );
  });
  return ordered;
}

async function loadTransitions(tx: PolicyTransaction, memberId: string) {
  return (
    await tx
      .select()
      .from(memberLifecycleTransition)
      .where(eq(memberLifecycleTransition.memberId, memberId))
      .for("update")
  ).map(transitionOf);
}

function effectiveColumns(boundary: Boundary) {
  if (boundary.precision === "day")
    return {
      effectivePrecision: "day" as const,
      effectiveDate: boundary.date,
      effectiveYear: null,
      effectiveSeason: null,
    };
  if (boundary.precision === "semester")
    return {
      effectivePrecision: "semester" as const,
      effectiveDate: null,
      effectiveYear: boundary.year,
      effectiveSeason: boundary.season,
    };
  throw new ProgressionRuleError("Lifecycle changes need a date or a semester.");
}

async function lockFor(tx: PolicyTransaction, actorId: string, memberId: string) {
  await requireManager(tx, actorId);
  await lockMember(tx, memberId);
  await requireManager(tx, actorId);
}

export async function recordLifecycleTransition(actorId: string, input: Record<string, unknown>) {
  const data = z.object({ memberId: uuid, stage }).parse(input);
  const effective = parseBoundary(input, "effective", ["day", "semester"]);
  return db.transaction(async (tx) => {
    await lockFor(tx, actorId, data.memberId);
    orderTransitions([
      ...(await loadTransitions(tx, data.memberId)),
      { id: "new", stage: data.stage, effective },
    ]);
    const [created] = await tx
      .insert(memberLifecycleTransition)
      .values({
        memberId: data.memberId,
        stage: data.stage,
        ...effectiveColumns(effective),
        source: "manual",
        recordedBy: actorId,
      })
      .returning({ id: memberLifecycleTransition.id });
    if (!created) throw new Error("Transition insert returned no row");
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      data.memberId,
      "personal.lifecycle.recorded",
      {
        transitionId: { previous: null, next: created.id },
        stage: { previous: null, next: data.stage },
        effective: { previous: null, next: boundaryCode(effective) },
      },
    );
    return created.id;
  });
}

async function ownerOf(id: string) {
  const [row] = await db
    .select({ memberId: memberLifecycleTransition.memberId })
    .from(memberLifecycleTransition)
    .where(eq(memberLifecycleTransition.id, id));
  if (!row) throw new WorkspaceAccessError();
  return row.memberId;
}

export async function correctLifecycleTransition(actorId: string, input: Record<string, unknown>) {
  const data = z.object({ id: uuid, stage }).parse(input);
  const effective = parseBoundary(input, "effective", ["day", "semester"]);
  const memberId = await ownerOf(data.id);
  await db.transaction(async (tx) => {
    await lockFor(tx, actorId, memberId);
    const existing = await loadTransitions(tx, memberId);
    const before = existing.find((transition) => transition.id === data.id);
    if (!before) throw new WorkspaceAccessError();
    orderTransitions(
      existing.map((transition) =>
        transition.id === data.id ? { ...transition, stage: data.stage, effective } : transition,
      ),
    );
    await tx
      .update(memberLifecycleTransition)
      .set({
        stage: data.stage,
        ...effectiveColumns(effective),
        correctedBy: actorId,
        correctedAt: new Date(),
      })
      .where(eq(memberLifecycleTransition.id, data.id));
    await recordWorkspaceActivity(tx, actorId, "member", memberId, "personal.lifecycle.corrected", {
      transitionId: { previous: data.id, next: data.id },
      stage: { previous: before.stage, next: data.stage },
      effective: { previous: boundaryCode(before.effective), next: boundaryCode(effective) },
    });
  });
}

export async function deleteLifecycleTransitionInError(actorId: string, id: string) {
  uuid.parse(id);
  const memberId = await ownerOf(id);
  await db.transaction(async (tx) => {
    await lockFor(tx, actorId, memberId);
    const existing = await loadTransitions(tx, memberId);
    const target = existing.find((transition) => transition.id === id);
    if (!target) throw new WorkspaceAccessError();
    orderTransitions(existing.filter((transition) => transition.id !== id));
    await tx.delete(memberLifecycleTransition).where(eq(memberLifecycleTransition.id, id));
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      memberId,
      "personal.lifecycle.deleted_in_error",
      {
        transitionId: { previous: id, next: null },
        stage: { previous: target.stage, next: null },
        effective: { previous: boundaryCode(target.effective), next: null },
      },
    );
  });
}

const optionalYear = z.preprocess(
  (value) => (value === "" || value === undefined ? null : value),
  z.coerce.number().int().min(1990).max(2100).nullable(),
);
const optionalSeason = z.preprocess(
  (value) => (value === "" || value === undefined ? null : value),
  z.enum(SEASONS).nullable(),
);

/** Cohort and expected graduation. The audit records which fields changed, never their values. */
export async function setMemberProfile(actorId: string, input: Record<string, unknown>) {
  const data = z
    .object({
      memberId: uuid,
      cohortYear: optionalYear,
      cohortSeason: optionalSeason,
      graduationYear: optionalYear,
      graduationSeason: optionalSeason,
    })
    .parse(input);
  for (const [y, s] of [
    [data.cohortYear, data.cohortSeason],
    [data.graduationYear, data.graduationSeason],
  ] as [number | null, Season | null][])
    if ((y === null) !== (s === null))
      throw new ProgressionRuleError("Choose both a semester and a year, or neither.");
  await db.transaction(async (tx) => {
    await lockFor(tx, actorId, data.memberId);
    const [before] = await tx
      .select()
      .from(memberProfile)
      .where(eq(memberProfile.memberId, data.memberId));
    const values = {
      cohortYear: data.cohortYear,
      cohortSeason: data.cohortSeason,
      graduationYear: data.graduationYear,
      graduationSeason: data.graduationSeason,
    };
    const changed = [
      ...(before?.cohortYear !== data.cohortYear || before?.cohortSeason !== data.cohortSeason
        ? ["cohort"]
        : []),
      ...(before?.graduationYear !== data.graduationYear ||
      before?.graduationSeason !== data.graduationSeason
        ? ["expectedGraduation"]
        : []),
    ];
    if (before && !changed.length) return;
    await tx
      .insert(memberProfile)
      .values({ memberId: data.memberId, ...values, updatedBy: actorId })
      .onConflictDoUpdate({
        target: memberProfile.memberId,
        set: { ...values, updatedBy: actorId, updatedAt: new Date() },
      });
    await recordWorkspaceActivity(
      tx,
      actorId,
      "member",
      data.memberId,
      "personal.profile.updated",
      {},
      changed,
    );
  });
}
