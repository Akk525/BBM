import { z } from "zod";
import { ProgressionRuleError } from "./errors";
import { epochMicros, formatInstant, toInstant } from "./instant";
import { SEASONS, type Season, localMidnight, nextDate, seasonLabel, seasonWindow } from "./terms";

/**
 * Temporal semantics (spec section 2). Mirrors the SQL functions in migration 0013; the parity
 * test in tests/progression-temporal.test.ts keeps them identical.
 *
 * Precision contract (see instant.ts): every bound and comparison is in epoch microseconds, the
 * resolution of PostgreSQL `timestamptz`. Instant boundaries hold `Instant`s parsed exactly from
 * the database; day and semester boundaries are local midnights in America/Indiana/Indianapolis.
 */
export type Boundary =
  | { precision: "instant"; at: Date }
  | { precision: "day"; date: string }
  | { precision: "semester"; year: number; season: Season }
  | { precision: "unknown" };
export type End = { state: "ongoing" } | { state: "ended"; boundary: Boundary };
export type Interval = { start: Boundary; end: End };
/**
 * A half-open range in epoch microseconds; `upper: null` means unbounded above (only for ongoing
 * intervals).
 */
export type Range = { lower: bigint; upper: bigint | null };
export type Relation = "definite" | "uncertain" | "undetermined" | "disjoint";

const micros = (value: Date) => epochMicros(value);

/** Earliest possible moment of a boundary in epoch microseconds; null when unknown. */
export function lowerOf(boundary: Boundary): bigint | null {
  switch (boundary.precision) {
    case "instant":
      return micros(boundary.at);
    case "day":
      return micros(localMidnight(boundary.date));
    case "semester":
      return micros(localMidnight(seasonWindow(boundary.year, boundary.season).start));
    default:
      return null;
  }
}

/** Latest possible moment of a boundary (exclusive) in epoch microseconds; null when unknown. */
export function upperOf(boundary: Boundary): bigint | null {
  switch (boundary.precision) {
    case "instant":
      return micros(boundary.at);
    case "day":
      return micros(localMidnight(nextDate(boundary.date)));
    case "semester":
      return micros(localMidnight(seasonWindow(boundary.year, boundary.season).end));
    default:
      return null;
  }
}

/**
 * Moments definitely inside the interval. `null` when a needed boundary is unknown (never an
 * unbounded range), `"empty"` when no moment is certain.
 */
export function certainCore({ start, end }: Interval): Range | "empty" | null {
  const latestStart = upperOf(start);
  if (latestStart === null) return null;
  if (end.state === "ongoing") return { lower: latestStart, upper: null };
  const earliestEnd = lowerOf(end.boundary);
  if (earliestEnd === null) return null;
  return latestStart < earliestEnd ? { lower: latestStart, upper: earliestEnd } : "empty";
}

/** Every moment that might be inside; null when undetermined. */
export function outerRange({ start, end }: Interval): Range | null {
  const earliestStart = lowerOf(start);
  if (earliestStart === null) return null;
  if (end.state === "ongoing") return { lower: earliestStart, upper: null };
  const latestEnd = upperOf(end.boundary);
  return latestEnd === null ? null : { lower: earliestStart, upper: latestEnd };
}

export function rangesOverlap(a: Range, b: Range): boolean {
  return (b.upper === null || a.lower < b.upper) && (a.upper === null || b.lower < a.upper);
}

export function relation(a: Interval, b: Interval): Relation {
  const coreA = certainCore(a);
  const coreB = certainCore(b);
  if (coreA && coreB && coreA !== "empty" && coreB !== "empty" && rangesOverlap(coreA, coreB))
    return "definite";
  const outerA = outerRange(a);
  const outerB = outerRange(b);
  if (!outerA || !outerB) return "undetermined";
  return rangesOverlap(outerA, outerB) ? "uncertain" : "disjoint";
}

/** Mirrors the `progression_consistent` CHECK: an end definitely not after its start. */
export function isConsistent({ start, end }: Interval): boolean {
  if (end.state === "ongoing") return true;
  const earliestStart = lowerOf(start);
  const latestEnd = upperOf(end.boundary);
  return earliestStart === null || latestEnd === null || earliestStart < latestEnd;
}

/** A is definitely before B (points): every possible moment of A precedes every one of B. */
export function definitelyBefore(a: Boundary, b: Boundary): boolean {
  const latestA = upperOf(a);
  const earliestB = lowerOf(b);
  return latestA !== null && earliestB !== null && latestA <= earliestB;
}

/** Constrained audit code; contains no free text. */
export function boundaryCode(value: Boundary | End): string {
  if ("state" in value) return value.state === "ongoing" ? "ongoing" : boundaryCode(value.boundary);
  switch (value.precision) {
    case "instant":
      return `instant:${formatInstant(value.at)}`;
    case "day":
      return `day:${value.date}`;
    case "semester":
      return `semester:${value.year}-${value.season}`;
    default:
      return "unknown";
  }
}

const dayFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});
const instantFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Indiana/Indianapolis",
  month: "short",
  day: "numeric",
  year: "numeric",
});

export function formatBoundary(boundary: Boundary): string {
  switch (boundary.precision) {
    case "instant":
      return instantFormat.format(boundary.at);
    case "day":
      return dayFormat.format(new Date(`${boundary.date}T00:00:00Z`));
    case "semester":
      return seasonLabel(boundary.year, boundary.season);
    default:
      return "unknown";
  }
}

export function formatInterval({ start, end }: Interval): string {
  const from = start.precision === "unknown" ? "Start unknown" : formatBoundary(start);
  if (end.state === "ongoing")
    return start.precision === "unknown" ? "Ongoing · start unknown" : `Since ${from}`;
  const to =
    end.boundary.precision === "unknown" ? "ended, date unknown" : formatBoundary(end.boundary);
  return `${from} – ${to}`;
}

type Prefix = "start" | "end";
type BoundaryColumns<P extends Prefix> = {
  [K in `${P}Precision` | `${P}At` | `${P}Date` | `${P}Year` | `${P}Season`]: unknown;
};

export function boundaryColumns<P extends Prefix>(prefix: P, boundary: Boundary | null) {
  const columns = {
    [`${prefix}Precision`]: boundary?.precision ?? null,
    [`${prefix}At`]: boundary?.precision === "instant" ? boundary.at : null,
    [`${prefix}Date`]: boundary?.precision === "day" ? boundary.date : null,
    [`${prefix}Year`]: boundary?.precision === "semester" ? boundary.year : null,
    [`${prefix}Season`]: boundary?.precision === "semester" ? boundary.season : null,
  };
  return columns as {
    [K in keyof BoundaryColumns<P>]: K extends `${P}Precision`
      ? Boundary["precision"]
      : K extends `${P}At`
        ? Date | null
        : K extends `${P}Date`
          ? string | null
          : K extends `${P}Year`
            ? number | null
            : Season | null;
  };
}

export function intervalColumns({ start, end }: Interval) {
  return {
    ...boundaryColumns("start", start),
    endState: end.state,
    ...boundaryColumns("end", end.state === "ended" ? end.boundary : null),
  };
}

type BoundaryRow = {
  precision: string | null;
  /** Text from Drizzle raw execution or the `instant` column, or an `Instant` from `pg`. */
  at: Date | string | null;
  date: string | null;
  year: number | null;
  season: string | null;
};
export function toBoundary(row: BoundaryRow): Boundary {
  switch (row.precision) {
    case "instant":
      if (row.at === null) throw new Error("Instant boundary without a value");
      return { precision: "instant", at: toInstant(row.at) };
    case "day":
      return { precision: "day", date: row.date as string };
    case "semester":
      return { precision: "semester", year: row.year as number, season: row.season as Season };
    default:
      return { precision: "unknown" };
  }
}

export type IntervalRow = {
  startPrecision: string;
  startAt: Date | string | null;
  startDate: string | null;
  startYear: number | null;
  startSeason: string | null;
  endState: string;
  endPrecision: string | null;
  endAt: Date | string | null;
  endDate: string | null;
  endYear: number | null;
  endSeason: string | null;
};
export function intervalOf(row: IntervalRow): Interval {
  const start = toBoundary({
    precision: row.startPrecision,
    at: row.startAt,
    date: row.startDate,
    year: row.startYear,
    season: row.startSeason,
  });
  if (row.endState === "ongoing") return { start, end: { state: "ongoing" } };
  return {
    start,
    end: {
      state: "ended",
      boundary: toBoundary({
        precision: row.endPrecision,
        at: row.endAt,
        date: row.endDate,
        year: row.endYear,
        season: row.endSeason,
      }),
    },
  };
}

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((value) => new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value);
const year = z.coerce.number().int().min(1990).max(2100);
const season = z.enum(SEASONS);

/**
 * Parses a form/command boundary. Live `instant` boundaries are never accepted from input.
 * Field names: `<prefix>Precision`, `<prefix>Date`, `<prefix>Year`, `<prefix>Season`.
 */
export function parseBoundary(
  input: Record<string, unknown>,
  prefix: string,
  allowed: readonly ("day" | "semester" | "unknown")[] = ["day", "semester", "unknown"],
): Boundary {
  const precision = input[`${prefix}Precision`];
  if (precision === "day" && allowed.includes("day")) {
    const date = isoDate.safeParse(input[`${prefix}Date`]);
    if (date.success) return { precision: "day", date: date.data };
    throw new ProgressionRuleError("Enter a valid date.");
  }
  if (precision === "semester" && allowed.includes("semester")) {
    const y = year.safeParse(input[`${prefix}Year`]);
    const s = season.safeParse(input[`${prefix}Season`]);
    if (y.success && s.success) return { precision: "semester", year: y.data, season: s.data };
    throw new ProgressionRuleError("Choose a semester and a year between 1990 and 2100.");
  }
  if (precision === "unknown" && allowed.includes("unknown")) return { precision: "unknown" };
  throw new ProgressionRuleError("Choose how precisely this date is known.");
}

/** `endState` is `ongoing` or `ended`; an ended boundary uses the `end` prefix. */
export function parseEnd(input: Record<string, unknown>, allowOngoing: boolean): End {
  if (input.endState === "ongoing") {
    if (!allowOngoing)
      throw new ProgressionRuleError(
        "Historical records must have ended. Current membership comes from live access.",
      );
    return { state: "ongoing" };
  }
  if (input.endState === "ended") return { state: "ended", boundary: parseBoundary(input, "end") };
  throw new ProgressionRuleError("Choose whether this is ongoing or has ended.");
}
