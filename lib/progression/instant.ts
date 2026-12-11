/**
 * Microsecond instants: the Slice 05 temporal precision contract.
 *
 * PostgreSQL `timestamptz` resolves microseconds; a JavaScript `Date` resolves milliseconds. Every
 * captured instant, every historical boundary and every comparison in the domain layer therefore
 * uses epoch microseconds (`bigint`), never `Date` arithmetic:
 *
 *   - Reads parse PostgreSQL text output exactly (`parseInstant`), whichever path delivered it:
 *     Drizzle raw execution and the `instant` schema column hand over text, and `db/client.ts`
 *     registers the same parser for ordinary `pg` reads.
 *   - Values are `Instant`s: a `Date` (so formatting, JSON and existing callers keep working) that
 *     also carries the microsecond within its millisecond.
 *   - Writes send `formatInstant` text with six fractional digits, so a stored value round-trips.
 *   - A plain `Date` is read as microsecond 0. It is only safe for values that never had
 *     sub-millisecond digits (local-midnight day and semester boundaries).
 */
export class Instant extends Date {
  /** Microseconds within the millisecond, 0–999. */
  readonly microsecond: number;

  constructor(epochMs: number, microsecond = 0) {
    super(epochMs);
    if (!Number.isInteger(microsecond) || microsecond < 0 || microsecond > 999)
      throw new RangeError("Microsecond out of range");
    this.microsecond = microsecond;
  }
}

/** Exact position on the time line in microseconds since the Unix epoch. */
export function epochMicros(value: Date): bigint {
  const ms = value.getTime();
  if (!Number.isFinite(ms)) throw new RangeError("Invalid instant");
  return BigInt(ms) * 1000n + BigInt(value instanceof Instant ? value.microsecond : 0);
}

export function fromEpochMicros(micros: bigint): Instant {
  const ms = micros / 1000n - (micros % 1000n < 0n ? 1n : 0n);
  return new Instant(Number(ms), Number(micros - ms * 1000n));
}

export function compareInstants(a: Date, b: Date): number {
  const x = epochMicros(a);
  const y = epochMicros(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

const pad = (value: number, width = 2) => String(value).padStart(width, "0");

/** `YYYY-MM-DDTHH:MM:SS.ffffffZ` in UTC: exact, and accepted by PostgreSQL as `timestamptz`. */
export function formatInstant(value: Date): string {
  const micros = epochMicros(value);
  const whole = fromEpochMicros(micros);
  const year = whole.getUTCFullYear();
  if (year < 1 || year > 9999) throw new RangeError("Instant outside the supported years");
  const fraction = whole.getUTCMilliseconds() * 1000 + whole.microsecond;
  return `${pad(year, 4)}-${pad(whole.getUTCMonth() + 1)}-${pad(whole.getUTCDate())}T${pad(
    whole.getUTCHours(),
  )}:${pad(whole.getUTCMinutes())}:${pad(whole.getUTCSeconds())}.${pad(fraction, 6)}Z`;
}

// PostgreSQL ISO output (`2026-01-01 00:00:00.123456+00`, any session time zone, offsets down to
// seconds) and ISO 8601 (`2026-01-01T00:00:00.123456Z`). Years are four digits, AD only.
const PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,6}))?(Z|[+-]\d{2}(?::?\d{2}(?::?\d{2})?)?)$/;

/** Parses an exact instant, or returns null when the text is not a finite AD timestamp. */
export function tryParseInstant(text: string): Instant | null {
  const match = PATTERN.exec(text);
  if (!match) return null;
  const [, y, mo, d, h, mi, s, fraction = "", zone = "Z"] = match;
  let offsetSeconds = 0;
  if (zone !== "Z") {
    const digits = zone.slice(1).replaceAll(":", "");
    offsetSeconds =
      (Number(digits.slice(0, 2)) * 3600 +
        Number(digits.slice(2, 4) || 0) * 60 +
        Number(digits.slice(4, 6) || 0)) *
      (zone.startsWith("-") ? -1 : 1);
  }
  const date = Date.UTC(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s));
  const check = new Date(date);
  if (
    check.getUTCFullYear() !== Number(y) ||
    check.getUTCMonth() !== Number(mo) - 1 ||
    check.getUTCDate() !== Number(d)
  )
    return null;
  const micros =
    (BigInt(date) - BigInt(offsetSeconds) * 1000n) * 1000n + BigInt(fraction.padEnd(6, "0"));
  return fromEpochMicros(micros);
}

export function parseInstant(text: string): Instant {
  const parsed = tryParseInstant(text);
  if (!parsed) throw new RangeError("Unsupported timestamp representation");
  return parsed;
}

/** Normalizes a driver value. Text is parsed exactly; an existing Date is kept as given. */
export function toInstant(value: Date | string): Date {
  return typeof value === "string" ? parseInstant(value) : value;
}
