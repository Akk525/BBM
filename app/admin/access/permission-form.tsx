"use client";
import { adminAction } from "@/app/admin/actions";
import { FormDialog } from "@/app/components/form-dialog";
import { WorkspaceForm } from "@/app/components/workspace-form";
import { useState } from "react";

export type OrgPermission = "administrator" | "leadership" | "member";

const LABELS: Record<OrgPermission, string> = {
  member: "Member",
  leadership: "Leadership",
  administrator: "Administrator",
};
const EFFECTS: Record<OrgPermission, string> = {
  member:
    "They will have only the access their verticals and projects grant. Any board, organization-wide or administrator access that came from this permission ends.",
  leadership:
    "They can read every project, vertical, organization and board meeting, and manage board meetings and CRM records. They cannot manage members, permissions or access requests.",
  administrator:
    "They can read and change every record, and manage members, permissions, positions and access requests, including yours.",
};

function PermissionFields({ name, current }: { name: string; current: OrgPermission }) {
  const [next, setNext] = useState<OrgPermission | "">("");
  return (
    <>
      <label>
        New permission
        <select
          name="permission"
          required
          value={next}
          onChange={(event) => setNext(event.target.value as OrgPermission | "")}
        >
          <option value="">Choose a permission</option>
          {(Object.keys(LABELS) as OrgPermission[])
            .filter((value) => value !== current)
            .map((value) => (
              <option key={value} value={value}>
                {LABELS[value]}
              </option>
            ))}
        </select>
      </label>
      <output className="field-hint">
        {next ? (
          <>
            {name} changes from {LABELS[current]} to {LABELS[next]}. {EFFECTS[next]}
          </>
        ) : (
          "Choose a permission to see what changes."
        )}
      </output>
      <label className="confirm-check">
        <input type="checkbox" name="confirm" required />
        <span>I understand this changes what {name} can see and do</span>
      </label>
    </>
  );
}

export function PermissionForm({
  memberId,
  name,
  current,
}: { memberId: string; name: string; current: OrgPermission }) {
  return (
    <FormDialog
      title={`Change ${name}'s permission`}
      trigger="Change permission"
      triggerLabel={`Change ${name}'s organization permission`}
      description={`Currently ${LABELS[current]}. The change applies from their next request. Verticals, projects, positions, history and wallets stay the same.`}
    >
      <WorkspaceForm action={adminAction} label="Change permission">
        <input type="hidden" name="operation" value="set_permission" />
        <input type="hidden" name="memberId" value={memberId} />
        <input type="hidden" name="expected" value={current} />
        <PermissionFields name={name} current={current} />
      </WorkspaceForm>
    </FormDialog>
  );
}
