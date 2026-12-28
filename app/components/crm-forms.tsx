import { FormDialog } from "@/app/components/form-dialog";
import { WorkspaceForm } from "@/app/components/workspace-form";
import {
  archiveContactAction,
  archiveOpportunityAction,
  archiveOrganizationAction,
  createContactAction,
  createOpportunityAction,
  createOrganizationAction,
  followUpAction,
  setMainContactAction,
  updateContactAction,
  updateOpportunityAction,
  updateOpportunityStageAction,
  updateOrganizationAction,
} from "@/app/crm-actions";
import type { externalContact, opportunity, organization } from "@/db/schema";
import { DEAL_KINDS, DEAL_STAGES, INACTIVE_STAGES } from "@/lib/crm/presentation";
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
  | "id"
  | "title"
  | "kind"
  | "stage"
  | "ownerId"
  | "nextFollowUp"
  | "nextStep"
  | "description"
  | "notes"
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
      trigger={record ? "Edit contact" : "New contact"}
      triggerLabel={record ? `Edit contact ${record.displayName}` : undefined}
      description={
        record
          ? `Update the details for ${record.displayName}.`
          : "Add a person at this organization."
      }
    >
      <WorkspaceForm
        action={record ? updateContactAction : createContactAction}
        label={record ? "Save contact" : "Create contact"}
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
      trigger="New deal"
      primary
    >
      <WorkspaceForm action={createOpportunityAction} label="Create deal">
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
          Next step (optional)
          <input name="nextStep" maxLength={200} placeholder="Send the sponsor deck" />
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
          Next step
          <input name="nextStep" maxLength={200} defaultValue={record.nextStep} />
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

/** The board's one-click move. It sends only the stage, like the quick edit. */
export function AdvanceStageForm({ record }: { record: Pick<Deal, "id" | "title" | "stage"> }) {
  const next = DEAL_STAGES[DEAL_STAGES.indexOf(record.stage) + 1];
  if (!next || INACTIVE_STAGES.includes(next)) return null;
  return (
    <WorkspaceForm
      action={updateOpportunityStageAction}
      label={`Move to ${label(next)}`}
      submitLabel={`Move ${record.title} to ${label(next)}`}
      className="inline-workspace-form"
    >
      <input type="hidden" name="opportunityId" value={record.id} />
      <input type="hidden" name="stage" value={next} />
    </WorkspaceForm>
  );
}

/** "I followed up": asks only when to do it again. */
export function FollowUpForm({ record }: { record: Pick<Deal, "id" | "title"> }) {
  const inDays = (days: number) =>
    new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
  const choices = [
    { label: "Tomorrow", value: inDays(1) },
    { label: "Next week", value: inDays(7) },
    { label: "In 2 weeks", value: inDays(14) },
    { label: "In a month", value: inDays(30) },
    { label: "No more follow-ups", value: "" },
  ];
  return (
    <FormDialog
      title="Followed up"
      trigger="Followed up"
      triggerLabel={`Followed up on ${record.title}`}
      description={`Nice. When should ${record.title} come back?`}
    >
      <WorkspaceForm action={followUpAction} label="Save follow-up">
        <input type="hidden" name="opportunityId" value={record.id} />
        <div className="choice-list" role="radiogroup" aria-label="Follow up again">
          {choices.map((choice) => (
            <label key={choice.label}>
              <input
                type="radio"
                name="nextFollowUp"
                value={choice.value}
                defaultChecked={choice.label === "Next week"}
              />
              {choice.label}
            </label>
          ))}
        </div>
      </WorkspaceForm>
    </FormDialog>
  );
}

export function MainContactForm({
  organizationId,
  contact,
  isMain,
}: {
  organizationId: string;
  contact: Pick<Contact, "personId" | "displayName">;
  isMain: boolean;
}) {
  return (
    <WorkspaceForm
      action={setMainContactAction}
      label={isMain ? "Remove as main contact" : "Make main contact"}
      submitLabel={
        isMain
          ? `Remove ${contact.displayName} as main contact`
          : `Make ${contact.displayName} the main contact`
      }
      className="inline-workspace-form"
    >
      <input type="hidden" name="organizationId" value={organizationId} />
      <input type="hidden" name="contactId" value={isMain ? "" : contact.personId} />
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
