/**
 * The single semester comparison convention (spec section 2.2), mirrored by the SQL functions
 * `progression_lower` / `progression_upper` in migration 0013.
 *
 * These windows are INTERNAL VALIDATION CONVENTIONS, not Purdue academic calendar dates. They are
 * never stored as boundary values and never displayed; the interface renders "Fall 2024".
 */
export const PROGRESSION_TIME_ZONE = "America/Indiana/Indianapolis";

export const SEASONS = ["spring", "summer", "fall"] as const;
export type Season = (typeof SEASONS)[number];

const pad = (value: number) => String(value).padStart(2, "0");
const isoDate = (year: number, month: number, day: number) =>
  `${String(year).padStart(4, "0")}-${pad(month)}-${pad(day)}`;

/** Local calendar window [start, endExclusive) for a semester, as ISO dates. */
export function seasonWindow(year: number, season: Season): { start: string; end: string } {
  if (season === "spring") return { start: isoDate(year, 1, 1), end: isoDate(year, 6, 1) };
  if (season === "summer") return { start: isoDate(year, 6, 1), end: isoDate(year, 8, 16) };
  return { start: isoDate(year, 8, 16), end: isoDate(year + 1, 1, 1) };
}

export function seasonLabel(year: number, season: Season): string {
  return `${season[0]?.toUpperCase()}${season.slice(1)} ${year}`;
}

const formatter = new Intl.DateTimeFormat("en-US", {
  timeZone: PROGRESSION_TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Offset (ms) of the zone at an instant: local wall time minus UTC. */
function offsetAt(instant: number): number {
  const parts = Object.fromEntries(
    formatter.formatToParts(new Date(instant)).map((part) => [part.type, part.value]),
  );
  const wall = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return wall - Math.floor(instant / 1000) * 1000;
}

/** The instant of local midnight starting an ISO date. Midnight never falls in a US DST gap. */
export function localMidnight(date: string): Date {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const wall = Date.UTC(year, month - 1, day);
  let instant = wall - offsetAt(wall);
  instant = wall - offsetAt(instant);
  return new Date(instant);
}

/** The local ISO date of an instant. */
export function localDate(instant: Date): string {
  const parts = Object.fromEntries(
    formatter.formatToParts(instant).map((part) => [part.type, part.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function nextDate(date: string): string {
  const [year, month, day] = date.split("-").map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  return isoDate(next.getUTCFullYear(), next.getUTCMonth() + 1, next.getUTCDate());
}
