"use client";
import { useId, useState } from "react";

type Precision = "day" | "semester" | "unknown";
export type BoundaryDefault = {
  precision: Precision;
  date?: string;
  year?: number;
  season?: string;
};

const SEASON_OPTIONS = [
  { value: "spring", label: "Spring" },
  { value: "summer", label: "Summer" },
  { value: "fall", label: "Fall" },
];

/**
 * One historical date boundary. The precision is always explicit: an unknown date is recorded as
 * unknown, never defaulted. Field names follow the domain parser: <prefix>Precision, <prefix>Date,
 * <prefix>Year and <prefix>Season.
 */
export function BoundaryField({
  prefix,
  legend,
  allowUnknown = true,
  initial,
}: {
  prefix: "start" | "end" | "effective";
  legend: string;
  allowUnknown?: boolean;
  initial?: BoundaryDefault;
}) {
  const [precision, setPrecision] = useState<Precision | "">(initial?.precision ?? "");
  const hint = useId();
  return (
    <fieldset className="boundary-field">
      <legend>{legend}</legend>
      <label>
        How precisely is this known?
        <select
          name={`${prefix}Precision`}
          required
          value={precision}
          aria-describedby={hint}
          onChange={(event) => setPrecision(event.target.value as Precision)}
        >
          <option value="" disabled>
            Choose precision
          </option>
          <option value="day">Exact day</option>
          <option value="semester">Semester only</option>
          {allowUnknown ? <option value="unknown">Not known</option> : null}
        </select>
      </label>
      {precision === "day" ? (
        <label>
          Date
          <input name={`${prefix}Date`} type="date" required defaultValue={initial?.date} />
        </label>
      ) : null}
      {precision === "semester" ? (
        <div className="boundary-semester">
          <label>
            Semester
            <select name={`${prefix}Season`} required defaultValue={initial?.season ?? ""}>
              <option value="" disabled>
                Choose
              </option>
              {SEASON_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Year
            <input
              name={`${prefix}Year`}
              type="number"
              inputMode="numeric"
              min={1990}
              max={2100}
              required
              defaultValue={initial?.year}
            />
          </label>
        </div>
      ) : null}
      <small id={hint} className="field-hint">
        {precision === "semester"
          ? "Semesters follow the workspace convention: Spring Jan–May, Summer Jun–mid Aug, Fall mid Aug–Dec (Indianapolis time)."
          : precision === "unknown"
            ? "Recorded as unknown. It is never treated as open-ended."
            : "Dates are interpreted in Indianapolis time."}
      </small>
    </fieldset>
  );
}

/** Whether a period has ended. Manual history must have ended; appointments may be ongoing. */
export function EndField({
  allowOngoing,
  initial,
}: {
  allowOngoing: boolean;
  initial?: { state: "ongoing" } | { state: "ended"; boundary: BoundaryDefault };
}) {
  const [state, setState] = useState(initial?.state ?? (allowOngoing ? "" : "ended"));
  return (
    <>
      {allowOngoing ? (
        <label>
          Status
          <select
            name="endState"
            required
            value={state}
            onChange={(event) => setState(event.target.value)}
          >
            <option value="" disabled>
              Choose
            </option>
            <option value="ongoing">Ongoing</option>
            <option value="ended">Ended</option>
          </select>
        </label>
      ) : (
        <input type="hidden" name="endState" value="ended" />
      )}
      {state === "ended" ? (
        <BoundaryField
          prefix="end"
          legend="End"
          initial={initial?.state === "ended" ? initial.boundary : undefined}
        />
      ) : null}
    </>
  );
}
