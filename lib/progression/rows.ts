import type { PolicyTransaction } from "@/lib/authz/policy";
import { type SQL, sql } from "drizzle-orm";
import type { Boundary, Interval, IntervalRow } from "./temporal";
import { intervalOf } from "./temporal";

/** Shared SQL plumbing for interval tables. Table and column names are constants, never input. */
export const INTERVAL_SELECT =
  sql.raw(`start_precision::text as "startPrecision", start_at as "startAt",
  start_date::text as "startDate", start_year as "startYear", start_season::text as "startSeason",
  end_state::text as "endState", end_precision::text as "endPrecision", end_at as "endAt",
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
      sql`${boundary?.precision === "instant" ? boundary.at.toISOString() : null}::timestamptz`,
    ],
    [`${prefix}_date`, sql`${boundary?.precision === "day" ? boundary.date : null}::date`],
    [`${prefix}_year`, sql`${boundary?.precision === "semester" ? boundary.year : null}::smallint`],
    [
      `${prefix}_season`,
      sql`${boundary?.precision === "semester" ? boundary.season : null}::academic_season`,
    ],
  ];
}

export function intervalValues({ start, end }: Interval): [string, SQL][] {
  return [
    ...boundaryValues("start", start),
    ["end_state", sql`${end.state}::period_end_state`],
    ...boundaryValues("end", end.state === "ended" ? end.boundary : null),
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
