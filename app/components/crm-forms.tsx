import { FormDialog } from "@/app/components/form-dialog";
import { WorkspaceForm } from "@/app/components/workspace-form";
import {
  archiveContactAction,
  archiveOpportunityAction,
  archiveOrganizationAction,
  createContactAction,
  createOpportunityAction,
  createOrganizationAction,
  updateContactAction,
  updateOpportunityAction,
  updateOpportunityStageAction,
  updateOrganizationAction,
} from "@/app/crm-actions";
import type { externalContact, opportunity, organization } from "@/db/schema";
import { DEAL_KINDS, DEAL_STAGES } from "@/lib/crm/presentation";
import { label } from "@/lib/workspace/presentation";

type Organization = Pick<
  typeof organization.$inferSelect,
  "id" | "name" | "website" | "description"
>;
type Contact = Pick<
  typeof externalContact.$inferSelect,
  "personId" | "displayName" | "title" | "email" | "notes"
>;
type Deal = Pick<
  typeof opportunity.$inferSelect,
  "id" | "title" | "kind" | "stage" | "ownerId" | "nextFollowUp" | "description" | "notes"
>;
type Owner = { id: string; displayName: string };

const options = (values: readonly string[]) =>
  values.map((value) => (
    <option key={value} value={value}>
      {label(value)}
    </option>
  ));

export function OrganizationForm({ record }: { record?: Organization }) {
  return (
    <FormDialog
      title={record ? "Edit organization" : "New organization"}
      trigger={record ? "Edit organization" : "New organization"}
      description={
        record
          ? "Update the name, website and description."
          : "Add a partner to the shared directory."
      }
      primary={!record}
    >
      <WorkspaceForm
        action={record ? updateOrganizationAction : createOrganizationAction}
        label={record ? "Save organization" : "Create organization"}
      >
        {record ? <input type="hidden" name="organizationId" value={record.id} /> : null}
        <label>
          Name
          <input name="name" defaultValue={record?.name} maxLength={160} required />
        </label>
        <label>
          Website
          <input
            name="website"
            type="url"
            placeholder="https://"
            defaultValue={record?.website ?? ""}
          />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={4}
            maxLength={4000}
            defaultValue={record?.description}
          />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function ContactForm({
  organizationId,
  record,
}:
  | { organizationId: string; record?: undefined }
  | { organizationId?: undefined; record: Contact }) {
  return (
    <FormDialog
      title={record ? "Edit contact" : "New contact"}
      trigger={record ? "Edit contact" : "Add contact"}
      triggerLabel={record ? `Edit contact ${record.displayName}` : undefined}
      description={
        record
          ? `Update the details for ${record.displayName}.`
          : "Add a person at this organization."
      }
    >
      <WorkspaceForm
        action={record ? updateContactAction : createContactAction}
        label={record ? "Save contact" : "Add contact"}
      >
        {record ? (
          <input type="hidden" name="contactId" value={record.personId} />
        ) : (
          <input type="hidden" name="organizationId" value={organizationId} />
        )}
        <label>
          Name
          <input name="displayName" defaultValue={record?.displayName} maxLength={160} required />
        </label>
        <label>
          Title
          <input name="title" defaultValue={record?.title ?? ""} maxLength={160} />
        </label>
        <label>
          Email
          <input name="email" type="email" defaultValue={record?.email ?? ""} maxLength={254} />
        </label>
        <label>
          Notes
          <textarea name="notes" defaultValue={record?.notes} rows={3} maxLength={4000} />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

/** A new deal belongs to one organization, or offers a choice of them. */
export function NewDealForm({
  organizationId,
  organizations = [],
}: { organizationId?: string; organizations?: { id: string; name: string }[] }) {
  return (
    <FormDialog
      title="New deal"
      description="Record a new deal. You become its owner."
      trigger="Add deal"
      primary
    >
      <WorkspaceForm action={createOpportunityAction} label="Add deal">
        {organizationId ? (
          <input type="hidden" name="organizationId" value={organizationId} />
        ) : (
          <label>
            Organization
            <select name="organizationId" defaultValue="" required>
              <option value="">Choose an organization</option>
              {organizations.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label>
          Title
          <input name="title" maxLength={160} required />
        </label>
        <label>
          Type
          <select name="kind" defaultValue="collaboration">
            {options(DEAL_KINDS)}
          </select>
        </label>
        <label>
          Next follow-up
          <input name="nextFollowUp" type="date" />
        </label>
        <label>
          Description
          <textarea name="description" rows={3} maxLength={4000} />
        </label>
        <label>
          Notes
          <textarea name="notes" rows={3} maxLength={4000} />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function EditDealForm({ record, owners }: { record: Deal; owners: Owner[] }) {
  return (
    <FormDialog
      title="Edit deal"
      description="Update the owner, stage, next follow-up and notes."
      trigger="Edit deal"
    >
      <WorkspaceForm action={updateOpportunityAction} label="Save deal">
        <input type="hidden" name="opportunityId" value={record.id} />
        <label>
          Title
          <input name="title" defaultValue={record.title} maxLength={160} required />
        </label>
        <label>
          Type
          <select name="kind" defaultValue={record.kind}>
            {options(DEAL_KINDS)}
          </select>
        </label>
        <label>
          Stage
          <select name="stage" defaultValue={record.stage}>
            {options(DEAL_STAGES)}
          </select>
        </label>
        <label>
          Owner
          <select name="ownerId" defaultValue={record.ownerId ?? ""}>
            <option value="">Unassigned</option>
            {owners.map((owner) => (
              <option key={owner.id} value={owner.id}>
                {owner.displayName}
              </option>
            ))}
          </select>
        </label>
        <label>
          Next follow-up
          <input name="nextFollowUp" type="date" defaultValue={record.nextFollowUp ?? ""} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={3}
            maxLength={4000}
            defaultValue={record.description}
          />
        </label>
        <label>
          Notes
          <textarea name="notes" rows={5} maxLength={4000} defaultValue={record.notes} />
        </label>
      </WorkspaceForm>
    </FormDialog>
  );
}

/** The one quick edit: it sends only the stage, so it cannot undo someone else's other changes. */
export function StageForm({ record }: { record: Pick<Deal, "id" | "title" | "stage"> }) {
  return (
    <WorkspaceForm
      action={updateOpportunityStageAction}
      label="Save"
      submitLabel={`Save stage for ${record.title}`}
      className="stage-quick-edit"
    >
      <input type="hidden" name="opportunityId" value={record.id} />
      {/* The key keeps the saved stage selected: React resets a select to its first default. */}
      <select
        key={record.stage}
        name="stage"
        aria-label={`Stage for ${record.title}`}
        defaultValue={record.stage}
      >
        {options(DEAL_STAGES)}
      </select>
    </WorkspaceForm>
  );
}

const ARCHIVE = {
  organization: {
    action: archiveOrganizationAction,
    field: "organizationId",
    effect: "The organization and its deals leave the active lists. Everything stays readable.",
  },
  contact: {
    action: archiveContactAction,
    field: "contactId",
    effect: "The contact leaves the active lists and stays under Archived contacts.",
  },
  deal: {
    action: archiveOpportunityAction,
    field: "opportunityId",
    effect: "The deal leaves the active lists and stays readable from its organization.",
  },
} as const;

export function ArchiveForm({
  kind,
  id,
  name,
}: { kind: keyof typeof ARCHIVE; id: string; name: string }) {
  const { action, field, effect } = ARCHIVE[kind];
  return (
    <FormDialog
      title={`Archive ${name}?`}
      trigger={`Archive ${kind}`}
      triggerLabel={`Archive ${kind} ${name}`}
      description={`${effect} This cannot be undone here.`}
    >
      <WorkspaceForm action={action} label={`Archive ${kind}`}>
        <input type="hidden" name={field} value={id} />
      </WorkspaceForm>
    </FormDialog>
  );
}
