import { progressionAction } from "@/app/progression-actions";
import type { Boundary, Interval } from "@/lib/progression/temporal";
import type { ReactNode } from "react";
import { type BoundaryDefault, BoundaryField, EndField } from "./boundary-field";
import { FormDialog } from "./form-dialog";
import { WorkspaceForm } from "./workspace-form";

type Choice = { id: string; name: string };
type Scope = "team" | "project";
const ROLES: Record<Scope, string[]> = {
  team: ["member", "lead"],
  project: ["lead", "contributor", "viewer"],
};
const label = (value: string) => value.charAt(0).toUpperCase() + value.slice(1);

function editable(boundary: Boundary): BoundaryDefault | undefined {
  if (boundary.precision === "day") return { precision: "day", date: boundary.date };
  if (boundary.precision === "semester")
    return { precision: "semester", year: boundary.year, season: boundary.season };
  if (boundary.precision === "unknown") return { precision: "unknown" };
  return undefined;
}

function Command({
  operation,
  label: submit,
  hidden,
  children,
}: {
  operation: string;
  label: string;
  hidden: Record<string, string>;
  children?: ReactNode;
}) {
  return (
    <WorkspaceForm action={progressionAction} label={submit} className="crm-form progression-form">
      <input type="hidden" name="operation" value={operation} />
      {Object.entries(hidden).map(([name, value]) => (
        <input key={name} type="hidden" name={name} value={value} />
      ))}
      {children}
    </WorkspaceForm>
  );
}

export function RecordPeriodForm({
  scope,
  memberId,
  choices,
}: { scope: Scope; memberId: string; choices: Choice[] }) {
  const noun = scope === "team" ? "vertical" : "project";
  return (
    <FormDialog
      title={`Record past ${noun} membership`}
      trigger={`Add ${noun} history`}
      description={`Backfill a ${noun} membership that has ended. This never changes current access.`}
    >
      <Command operation="record_period" label="Record history" hidden={{ scope, memberId }}>
        <label>
          {label(noun)}
          <select name="scopeId" required defaultValue="">
            <option value="" disabled>
              Choose a {noun}
            </option>
            {choices.map((choice) => (
              <option key={choice.id} value={choice.id}>
                {choice.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Role for the whole period (optional)
          <select name="role" defaultValue="">
            <option value="">No role recorded</option>
            {ROLES[scope].map((role) => (
              <option key={role} value={role}>
                {label(role)}
              </option>
            ))}
          </select>
        </label>
        <BoundaryField prefix="start" legend="Start" />
        <EndField allowOngoing={false} />
      </Command>
    </FormDialog>
  );
}

export function RecordRoleForm({
  scope,
  periodId,
  context,
}: { scope: Scope; periodId: string; context: string }) {
  return (
    <FormDialog
      title="Record past role"
      trigger="Add role"
      triggerLabel={`Add role to ${context}`}
      description={`A role must lie within ${context}.`}
    >
      <Command operation="record_role" label="Record role" hidden={{ scope, periodId }}>
        <label>
          Role
          <select name="role" required defaultValue="">
            <option value="" disabled>
              Choose a role
            </option>
            {ROLES[scope].map((role) => (
              <option key={role} value={role}>
                {label(role)}
              </option>
            ))}
          </select>
        </label>
        <BoundaryField prefix="start" legend="Start" />
        <EndField allowOngoing={false} />
      </Command>
    </FormDialog>
  );
}

/** Corrects recorded dates. Exact captured times and live endings are not offered. */
export function CorrectPeriodForm({
  scope,
  kind,
  id,
  interval,
  context,
}: {
  scope: Scope;
  kind: "period" | "role";
  id: string;
  interval: Interval;
  context: string;
}) {
  const start = editable(interval.start);
  const end = interval.end.state === "ended" ? editable(interval.end.boundary) : undefined;
  if (!start && !end) return null;
  return (
    <FormDialog
      title="Correct dates"
      trigger="Correct"
      triggerLabel={`Correct dates for ${context}`}
      description={context}
    >
      <Command operation="correct_period" label="Save correction" hidden={{ scope, kind, id }}>
        {start ? <BoundaryField prefix="start" legend="Start" initial={start} /> : null}
        {end ? <EndField allowOngoing={false} initial={{ state: "ended", boundary: end }} /> : null}
        {!end ? (
          <p className="field-hint">The end follows live access and cannot be corrected here.</p>
        ) : null}
      </Command>
    </FormDialog>
  );
}

export function DeleteInErrorForm({
  operation,
  hidden,
  context,
}: {
  operation: string;
  hidden: Record<string, string>;
  context: string;
}) {
  return (
    <FormDialog
      title="Delete record entered in error?"
      trigger="Delete"
      triggerLabel={`Delete ${context} entered in error`}
      description={`Removes ${context}. The deletion is kept in the audit history. Use this only for records entered by mistake.`}
    >
      <Command operation={operation} label="Delete record" hidden={hidden} />
    </FormDialog>
  );
}

export function AppointmentForm({
  memberId,
  positionId,
  members,
  positions,
}: {
  memberId?: string;
  positionId?: string;
  members?: Choice[];
  positions?: Choice[];
}) {
  const hidden: Record<string, string> = {};
  if (memberId) hidden.memberId = memberId;
  if (positionId) hidden.positionId = positionId;
  return (
    <FormDialog
      title="Record appointment"
      trigger="Add appointment"
      description="Record a position held now or in the past. Appointments do not grant permissions."
    >
      <Command operation="record_appointment" label="Record appointment" hidden={hidden}>
        {positions ? (
          <label>
            Position
            <select name="positionId" required defaultValue="">
              <option value="" disabled>
                Choose a position
              </option>
              {positions.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {members ? (
          <label>
            Member
            <select name="memberId" required defaultValue="">
              <option value="" disabled>
                Choose a member
              </option>
              {members.map((choice) => (
                <option key={choice.id} value={choice.id}>
                  {choice.name}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <label>
          Title at the time (optional)
          <input
            name="title"
            maxLength={120}
            placeholder="Defaults to the current position title"
          />
        </label>
        <BoundaryField prefix="start" legend="Start" />
        <EndField allowOngoing />
      </Command>
    </FormDialog>
  );
}

export function CorrectAppointmentForm({
  id,
  title,
  interval,
  context,
}: {
  id: string;
  title: string;
  interval: Interval;
  context: string;
}) {
  const start = editable(interval.start);
  return (
    <FormDialog
      title="Correct appointment"
      trigger="Correct"
      triggerLabel={`Correct ${context}`}
      description={context}
    >
      <Command operation="correct_appointment" label="Save correction" hidden={{ id }}>
        <label>
          Title at the time
          <input name="title" required maxLength={120} defaultValue={title} />
        </label>
        <BoundaryField prefix="start" legend="Start" initial={start} />
        <EndField
          allowOngoing
          initial={
            interval.end.state === "ended"
              ? {
                  state: "ended",
                  boundary: editable(interval.end.boundary) ?? { precision: "unknown" },
                }
              : { state: "ongoing" }
          }
        />
      </Command>
    </FormDialog>
  );
}

const STAGES = ["new", "active", "inactive", "alumni"];

export function LifecycleForm({
  memberId,
  record,
}: {
  memberId: string;
  record?: { id: string; stage: string; effective: Boundary };
}) {
  return (
    <FormDialog
      title={record ? "Correct lifecycle entry" : "Record lifecycle stage"}
      trigger={record ? "Correct" : "Add lifecycle stage"}
      triggerLabel={record ? `Correct ${record.stage} lifecycle entry` : undefined}
      description="Lifecycle never changes access or archival. Entries must be in a clear order."
    >
      <Command
        operation={record ? "correct_lifecycle" : "record_lifecycle"}
        label="Save stage"
        hidden={record ? { id: record.id } : { memberId }}
      >
        <label>
          Stage
          <select name="stage" required defaultValue={record?.stage ?? ""}>
            <option value="" disabled>
              Choose a stage
            </option>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {label(stage)}
              </option>
            ))}
          </select>
        </label>
        <BoundaryField
          prefix="effective"
          legend="Effective from"
          allowUnknown={false}
          initial={record ? editable(record.effective) : undefined}
        />
      </Command>
    </FormDialog>
  );
}

type Term = { year: number; season: string } | null;
function TermFields({
  name,
  legend,
  value,
}: { name: "cohort" | "graduation"; legend: string; value: Term }) {
  return (
    <fieldset className="boundary-field">
      <legend>{legend}</legend>
      <div className="boundary-semester">
        <label>
          Semester
          <select name={`${name}Season`} defaultValue={value?.season ?? ""}>
            <option value="">Not recorded</option>
            <option value="spring">Spring</option>
            <option value="summer">Summer</option>
            <option value="fall">Fall</option>
          </select>
        </label>
        <label>
          Year
          <input
            name={`${name}Year`}
            type="number"
            min={1990}
            max={2100}
            defaultValue={value?.year}
          />
        </label>
      </div>
    </fieldset>
  );
}

export function ProfileForm({
  memberId,
  cohort,
  expectedGraduation,
}: {
  memberId: string;
  cohort: Term;
  expectedGraduation: Term;
}) {
  return (
    <FormDialog
      title="Edit cohort and graduation"
      trigger="Edit"
      triggerLabel="Edit cohort and graduation"
      description="Leave both fields empty to clear a value. Graduation never changes lifecycle."
    >
      <Command operation="set_profile" label="Save" hidden={{ memberId }}>
        <TermFields name="cohort" legend="Joined cohort" value={cohort} />
        <TermFields name="graduation" legend="Expected graduation" value={expectedGraduation} />
      </Command>
    </FormDialog>
  );
}

export function ArchiveMemberForm({ memberId, name }: { memberId: string; name: string }) {
  return (
    <FormDialog
      title={`Archive ${name}'s account?`}
      trigger="Archive account"
      description="Signs them out everywhere and blocks future sign-in. History, memberships and wallet identity are kept. At least one active administrator must remain."
    >
      <Command operation="archive_member" label="Archive account" hidden={{ memberId }} />
    </FormDialog>
  );
}

export function PositionForm({
  teams,
  record,
}: {
  teams: Choice[];
  record?: { id: string; title: string; teamId: string | null; seatLimit: number | null };
}) {
  return (
    <FormDialog
      title={record ? "Edit position" : "New position"}
      trigger={record ? "Edit position" : "New position"}
      triggerLabel={record ? `Edit ${record.title}` : undefined}
      primary={!record}
      description="Renaming keeps each appointment's historical title. Positions do not grant permissions."
    >
      <Command
        operation={record ? "update_position" : "create_position"}
        label={record ? "Save position" : "Create position"}
        hidden={record ? { id: record.id } : {}}
      >
        <label>
          Title
          <input name="title" required maxLength={120} defaultValue={record?.title} />
        </label>
        {record ? null : (
          <label>
            Vertical (optional)
            <select name="teamId" defaultValue="">
              <option value="">Organization-wide</option>
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Seats (leave empty for unlimited)
          <input
            name="seatLimit"
            type="number"
            min={1}
            max={100}
            defaultValue={record?.seatLimit ?? ""}
          />
        </label>
      </Command>
    </FormDialog>
  );
}

export function ArchivePositionForm({ id, title }: { id: string; title: string }) {
  return (
    <FormDialog
      title={`Archive ${title}?`}
      trigger="Archive position"
      triggerLabel={`Archive ${title}`}
      description="The position stops accepting appointments. Its history and current holders are kept."
    >
      <Command operation="archive_position" label="Archive position" hidden={{ id }} />
    </FormDialog>
  );
}
