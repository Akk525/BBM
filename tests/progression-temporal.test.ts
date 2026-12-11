import { db } from "@/db/client";
import { member, person, team, teamMembershipPeriod } from "@/db/schema";
import { formatInstant, fromEpochMicros, parseInstant } from "@/lib/progression/instant";
import {
  type Boundary,
  type End,
  type Interval,
  certainCore,
  intervalColumns,
  isConsistent,
  lowerOf,
  relation,
  upperOf,
} from "@/lib/progression/temporal";
import { localDate, localMidnight } from "@/lib/progression/terms";
import { sql } from "drizzle-orm";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";

const boundaries: Boundary[] = [
  { precision: "unknown" },
  { precision: "instant", at: new Date("2026-03-08T06:59:59.999Z") },
  { precision: "instant", at: new Date("2026-03-08T07:00:00.000Z") },
  { precision: "instant", at: new Date("2026-03-08T15:30:00.123Z") },
  { precision: "instant", at: new Date("2026-11-01T04:00:00Z") },
  // Microsecond parity: sub-millisecond, adjacent microseconds, and one microsecond either side
  // of a local midnight (a day boundary in America/Indiana/Indianapolis).
  { precision: "instant", at: parseInstant("2026-03-08T15:30:00.123456Z") },
  { precision: "instant", at: parseInstant("2026-03-08T15:30:00.123457Z") },
  { precision: "instant", at: parseInstant("2026-03-08T04:59:59.999999Z") },
  { precision: "instant", at: parseInstant("2026-03-08T05:00:00.000001Z") },
  { precision: "day", date: "2026-03-08" }, // spring forward
  { precision: "day", date: "2026-11-01" }, // fall back
  { precision: "day", date: "2026-03-09" },
  { precision: "day", date: "2025-12-31" },
  { precision: "day", date: "2026-08-16" },
  { precision: "semester", year: 2026, season: "spring" },
  { precision: "semester", year: 2026, season: "summer" },
  { precision: "semester", year: 2025, season: "fall" },
  { precision: "semester", year: 2026, season: "fall" },
];
const ends: End[] = [
  { state: "ongoing" },
  ...boundaries.map((boundary) => ({ state: "ended" as const, boundary })),
];

const columnsOf = (b: Boundary | null) => [
  b?.precision ?? null,
  b?.precision === "instant" ? formatInstant(b.at) : null,
  b?.precision === "day" ? b.date : null,
  b?.precision === "semester" ? b.year : null,
  b?.precision === "semester" ? b.season : null,
];

async function sqlCore(interval: Interval) {
  const [sp, sa, sd, sy, ss] = columnsOf(interval.start);
  const [ep, ea, ed, ey, ese] = columnsOf(
    interval.end.state === "ended" ? interval.end.boundary : null,
  );
  const result = await db.execute<{
    is_null: boolean;
    empty: boolean | null;
    lo: string | null;
    hi: string | null;
    consistent: boolean;
  }>(sql`
    with v as (select progression_certain_core(
      ${sp}::boundary_precision, ${sa}::timestamptz, ${sd}::date, ${sy}::smallint, ${ss}::academic_season,
      ${interval.end.state}::period_end_state,
      ${ep}::boundary_precision, ${ea}::timestamptz, ${ed}::date, ${ey}::smallint, ${ese}::academic_season) as r,
      progression_consistent(
      ${sp}::boundary_precision, ${sa}::timestamptz, ${sd}::date, ${sy}::smallint, ${ss}::academic_season,
      ${interval.end.state}::period_end_state,
      ${ep}::boundary_precision, ${ea}::timestamptz, ${ed}::date, ${ey}::smallint, ${ese}::academic_season) as consistent)
    select r is null as is_null, isempty(r) as empty,
      to_char(lower(r) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as lo,
      to_char(upper(r) at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as hi,
      consistent from v`);
  return result.rows[0];
}

/** Exact microsecond rendering of a domain bound, comparable with PostgreSQL `US` output. */
const exact = (micros: bigint | null) =>
  micros === null ? null : formatInstant(fromEpochMicros(micros));

describe("Slice 05 temporal semantics", () => {
  it("local midnight follows Indiana DST and date round trips", () => {
    expect(localMidnight("2026-03-08").toISOString()).toBe("2026-03-08T05:00:00.000Z");
    expect(localMidnight("2026-03-09").toISOString()).toBe("2026-03-09T04:00:00.000Z");
    expect(localMidnight("2026-11-01").toISOString()).toBe("2026-11-01T04:00:00.000Z");
    expect(localMidnight("2026-11-02").toISOString()).toBe("2026-11-02T05:00:00.000Z");
    expect(localDate(new Date("2026-03-09T03:59:59Z"))).toBe("2026-03-08");
    expect(localDate(new Date("2026-03-09T04:00:00Z"))).toBe("2026-03-09");
  });

  it("TypeScript and PostgreSQL agree on every core and consistency combination", async () => {
    let compared = 0;
    for (const start of boundaries)
      for (const end of ends) {
        const interval = { start, end };
        const ts = certainCore(interval);
        const row = await sqlCore(interval);
        if (!row) throw Error("missing row");
        expect(row.consistent, JSON.stringify(interval)).toBe(isConsistent(interval));
        if (ts === null) expect(row.is_null, JSON.stringify(interval)).toBe(true);
        else if (ts === "empty") expect(row.empty, JSON.stringify(interval)).toBe(true);
        else {
          expect(row.empty, JSON.stringify(interval)).toBe(false);
          expect(row.lo).toBe(exact(ts.lower));
          expect(row.hi).toBe(exact(ts.upper));
        }
        compared++;
      }
    expect(compared).toBe(boundaries.length * ends.length);
  });

  it("boundary windows: instants are exact, days and semesters are uncertain windows", () => {
    const day: Boundary = { precision: "day", date: "2026-03-08" };
    expect(exact(lowerOf(day))).toBe("2026-03-08T05:00:00.000000Z");
    expect(exact(upperOf(day))).toBe("2026-03-09T04:00:00.000000Z"); // 23-hour day
    const fall: Boundary = { precision: "semester", year: 2025, season: "fall" };
    expect(exact(lowerOf(fall))).toBe("2025-08-16T04:00:00.000000Z");
    expect(exact(upperOf(fall))).toBe("2026-01-01T05:00:00.000000Z");
    expect(lowerOf({ precision: "unknown" })).toBeNull();
  });

  it("classifies definite, uncertain, undetermined and disjoint relations", () => {
    const at = (iso: string): Boundary => ({ precision: "instant", at: new Date(iso) });
    const ended = (boundary: Boundary): End => ({ state: "ended", boundary });
    const fall25: Boundary = { precision: "semester", year: 2025, season: "fall" };
    const spring26: Boundary = { precision: "semester", year: 2026, season: "spring" };
    // Same-day role change: [t1, t2) then [t2, ...) never overlap.
    expect(
      relation(
        { start: at("2026-03-10T14:00:00Z"), end: ended(at("2026-03-10T15:00:00Z")) },
        { start: at("2026-03-10T15:00:00Z"), end: { state: "ongoing" } },
      ),
    ).toBe("disjoint");
    expect(
      relation(
        { start: at("2026-01-01T12:00:00Z"), end: { state: "ongoing" } },
        { start: at("2026-02-01T12:00:00Z"), end: ended(at("2026-02-02T12:00:00Z")) },
      ),
    ).toBe("definite");
    // Fall 2025 – Spring 2026 against Spring 2026 – Fall 2026: both touch spring, never certain.
    expect(
      relation(
        { start: fall25, end: ended(spring26) },
        { start: spring26, end: ended({ precision: "semester", year: 2026, season: "fall" }) },
      ),
    ).toBe("uncertain");
    expect(
      relation(
        { start: { precision: "unknown" }, end: ended(spring26) },
        { start: fall25, end: { state: "ongoing" } },
      ),
    ).toBe("undetermined");
    expect(
      relation(
        {
          start: { precision: "day", date: "2024-01-10" },
          end: ended({ precision: "day", date: "2024-02-10" }),
        },
        { start: fall25, end: { state: "ongoing" } },
      ),
    ).toBe("disjoint");
  });

  describe("database constraints", () => {
    let memberId: string;
    let teamId: string;
    beforeEach(async () => {
      await resetDb();
      const [p] = await db.insert(person).values({ kind: "member" }).returning();
      if (!p) throw Error("fixture");
      memberId = p.id;
      await db
        .insert(member)
        .values({ personId: p.id, displayName: "Temporal", orgPermission: "member" });
      const [t] = await db
        .insert(team)
        .values({ name: "Temporal team", slug: "temporal" })
        .returning();
      if (!t) throw Error("fixture");
      teamId = t.id;
    });
    const insert = (interval: Interval, source: "live" | "manual" | "migration" = "live") =>
      db.insert(teamMembershipPeriod).values({
        memberId,
        teamId,
        ...intervalColumns(interval),
        source,
        recordedBy: source === "manual" ? memberId : null,
      });

    it("rejects zero-length and inverted intervals, accepts the same day", async () => {
      const t = new Date("2026-03-10T15:00:00Z");
      await expect(
        insert({
          start: { precision: "instant", at: t },
          end: { state: "ended", boundary: { precision: "instant", at: t } },
        }),
      ).rejects.toThrow();
      await expect(
        insert(
          {
            start: { precision: "day", date: "2026-03-11" },
            end: { state: "ended", boundary: { precision: "day", date: "2026-03-10" } },
          },
          "manual",
        ),
      ).rejects.toThrow();
      await insert(
        {
          start: { precision: "day", date: "2026-03-10" },
          end: { state: "ended", boundary: { precision: "day", date: "2026-03-10" } },
        },
        "manual",
      );
    });

    it("rejects definite overlap and permits uncertain or unknown overlap", async () => {
      const fall25: Boundary = { precision: "semester", year: 2025, season: "fall" };
      const spring26: Boundary = { precision: "semester", year: 2026, season: "spring" };
      const fall24: Boundary = { precision: "semester", year: 2024, season: "fall" };
      // Fall 2025 – Spring 2026 alone has an EMPTY core: it never forces a definite overlap.
      expect(certainCore({ start: fall25, end: { state: "ended", boundary: spring26 } })).toBe(
        "empty",
      );
      await insert({ start: fall24, end: { state: "ended", boundary: spring26 } }, "manual");
      await insert(
        {
          start: spring26,
          end: { state: "ended", boundary: { precision: "semester", year: 2026, season: "fall" } },
        },
        "manual",
      );
      await insert(
        { start: { precision: "unknown" }, end: { state: "ended", boundary: spring26 } },
        "manual",
      );
      await expect(
        insert(
          {
            start: { precision: "day", date: "2025-09-01" },
            end: { state: "ended", boundary: { precision: "day", date: "2025-10-01" } },
          },
          "manual",
        ),
      ).rejects.toThrow(/no_definite_overlap/);
    });

    it("rejects manual ongoing periods and manual instants", async () => {
      await expect(
        insert(
          { start: { precision: "day", date: "2025-01-01" }, end: { state: "ongoing" } },
          "manual",
        ),
      ).rejects.toThrow();
      await expect(
        insert(
          {
            start: { precision: "instant", at: new Date("2025-01-01T00:00:00Z") },
            end: { state: "ended", boundary: { precision: "day", date: "2025-02-01" } },
          },
          "manual",
        ),
      ).rejects.toThrow();
    });
  });
});
