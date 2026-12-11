import type { PolicyTransaction } from "@/lib/authz/policy";
import { type SQL, sql } from "drizzle-orm";
import { formatInstant } from "./instant";
import type { Boundary, End, Interval, IntervalRow } from "./temporal";
import { boundaryCode, intervalOf } from "./temporal";

/**
 * Shared SQL plumbing for interval tables. Table and column names are constants, never input.
 * Instants are selected as exact UTC text (microseconds) and parsed by `intervalOf`.
 */
const exactInstant = (column: string) =>
  `to_char(${column} at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`;
export const INTERVAL_SELECT =
  sql.raw(`start_precision::text as "startPrecision", ${exactInstant("start_at")} as "startAt",
  start_date::text as "startDate", start_year as "startYear", start_season::text as "startSeason",
  end_state::text as "endState", end_precision::text as "endPrecision", ${exactInstant("end_at")} as "endAt",
  end_date::text as "endDate", end_year as "endYear", end_season::text as "endSeason",
  source::text as source, recorded_by as "recordedBy", recorded_at as "recordedAt",
  corrected_by as "correctedBy", corrected_at as "correctedAt"`);

export type StoredInterval = IntervalRow & {
  id: string;
  source: "live" | "migration" | "manual";
  recordedBy: string | null;
  recordedAt: Date;
  correctedBy: string | null;
  correctedAt: Date | null;
};

function boundaryValues(prefix: "start" | "end", boundary: Boundary | null): [string, SQL][] {
  return [
    [`${prefix}_precision`, sql`${boundary?.precision ?? null}::boundary_precision`],
    [
      `${prefix}_at`,
      sql`${boundary?.precision === "instant" ? formatInstant(boundary.at) : null}::timestamptz`,
    ],
    [`${prefix}_date`, sql`${boundary?.precision === "day" ? boundary.date : null}::date`],
    [`${prefix}_year`, sql`${boundary?.precision === "semester" ? boundary.year : null}::smallint`],
    [
      `${prefix}_season`,
      sql`${boundary?.precision === "semester" ? boundary.season : null}::academic_season`,
    ],
  ];
}

function endValues(end: End): [string, SQL][] {
  return [
    ["end_state", sql`${end.state}::period_end_state`],
    ...boundaryValues("end", end.state === "ended" ? end.boundary : null),
  ];
}

export function intervalValues({ start, end }: Interval): [string, SQL][] {
  return [...boundaryValues("start", start), ...endValues(end)];
}

/**
 * Columns for a correction: only the side whose constrained code changed is written, so an
 * unchanged boundary (in particular an exact captured instant) is never rewritten.
 */
export function changedIntervalValues(before: Interval, after: Interval): [string, SQL][] {
  return [
    ...(boundaryCode(before.start) === boundaryCode(after.start)
      ? []
      : boundaryValues("start", after.start)),
    ...(boundaryCode(before.end) === boundaryCode(after.end) ? [] : endValues(after.end)),
  ];
}

export async function insertRow(
  tx: PolicyTransaction,
  table: string,
  values: [string, SQL][],
): Promise<string> {
  const columns = sql.raw(values.map(([column]) => `"${column}"`).join(", "));
  const result = await tx.execute<{ id: string }>(
    sql`insert into ${sql.raw(`"${table}"`)} (${columns}) values (${sql.join(
      values.map(([, value]) => value),
      sql`, `,
    )}) returning id`,
  );
  const id = result.rows[0]?.id;
  if (!id) throw new Error("Insert returned no row");
  return id;
}

export async function updateRow(
  tx: PolicyTransaction,
  table: string,
  id: string,
  values: [string, SQL][],
): Promise<void> {
  await tx.execute(
    sql`update ${sql.raw(`"${table}"`)} set ${sql.join(
      values.map(([column, value]) => sql`${sql.raw(`"${column}"`)} = ${value}`),
      sql`, `,
    )} where id = ${id}`,
  );
}

export function asInterval(row: IntervalRow): Interval {
  return intervalOf(row);
}
