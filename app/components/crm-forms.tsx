import { ConfirmSubmit } from "@/app/components/confirm-submit";
import { FormDialog } from "@/app/components/form-dialog";
import { PendingSubmit } from "@/app/components/pending-submit";
import {
  archiveContactAction,
  archiveOrganizationAction,
  createContactAction,
  createOpportunityAction,
  updateContactAction,
  updateOpportunityStageAction,
  updateOrganizationAction,
} from "@/app/crm-actions";
import type { externalContact, opportunity, organization } from "@/db/schema";

const STAGES = [
  "prospect",
  "contacted",
  "meeting",
  "pitching",
  "negotiating",
  "active",
  "dormant",
  "closed",
] as const;

export function EditRelationship({ record }: { record: typeof organization.$inferSelect }) {
  return (
    <FormDialog
      title="Edit relationship"
      description="Update the organization’s name, website and description."
      trigger="Edit relationship"
    >
      <form className="crm-form" action={updateOrganizationAction}>
        <input type="hidden" name="organizationId" value={record.id} />
        <label>
          Name
          <input name="name" defaultValue={record.name} maxLength={160} required />
        </label>
        <label>
          Website
          <input name="website" type="url" defaultValue={record.website ?? ""} />
        </label>
        <label>
          Description
          <textarea
            name="description"
            rows={4}
            maxLength={4000}
            defaultValue={record.description}
          />
        </label>
        <PendingSubmit className="primary-button">Save relationship</PendingSubmit>
      </form>
    </FormDialog>
  );
}

export function ArchiveRelationship({ id }: { id: string }) {
  return (
    <details className="archive-control">
      <summary>Archive relationship</summary>
      <p>
        The organization and its opportunities leave active lists and remain readable in history.
      </p>
      <form action={archiveOrganizationAction}>
        <input type="hidden" name="organizationId" value={id} />
        <ConfirmSubmit description="This record will leave active views and remain available in history.">
          Archive relationship
        </ConfirmSubmit>
      </form>
    </details>
  );
}

export function AddOpportunity({ organizationId }: { organizationId: string }) {
  return (
    <FormDialog
      title="New opportunity"
      description="Record a new opportunity for this organization."
      trigger="Add opportunity"
      primary
    >
      <form className="crm-form" action={createOpportunityAction}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <label>
          Title
          <input name="title" maxLength={160} required />
        </label>
        <label>
          Kind
          <select name="kind" defaultValue="collaboration">
            <option value="sponsorship">Sponsorship</option>
            <option value="collaboration">Collaboration</option>
            <option value="workshop">Workshop</option>
            <option value="grant">Grant</option>
            <option value="technical_partnership">Technical partnership</option>
            <option value="event">Event</option>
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
        <PendingSubmit className="primary-button">Add opportunity</PendingSubmit>
      </form>
    </FormDialog>
  );
}

export function ChangeStage({ record }: { record: typeof opportunity.$inferSelect }) {
  return (
    <FormDialog
      title="Change opportunity stage"
      description={`Update the pipeline stage for ${record.title}.`}
      trigger="Change stage"
    >
      <form className="crm-form" action={updateOpportunityStageAction}>
        <input type="hidden" name="opportunityId" value={record.id} />
        <label>
          Stage
          <select name="stage" defaultValue={record.stage}>
            {STAGES.map((stage) => (
              <option key={stage} value={stage}>
                {stage.replaceAll("_", " ")}
              </option>
            ))}
          </select>
        </label>
        <PendingSubmit className="primary-button">Update stage</PendingSubmit>
      </form>
    </FormDialog>
  );
}

export function AddContact({ organizationId }: { organizationId: string }) {
  return (
    <FormDialog
      title="New contact"
      description="Add a person to this organization’s contact records."
      trigger="Add contact"
    >
      <form className="crm-form" action={createContactAction}>
        <input type="hidden" name="organizationId" value={organizationId} />
        <label>
          Name
          <input name="displayName" maxLength={160} required />
        </label>
        <label>
          Title
          <input name="title" maxLength={160} />
        </label>
        <label>
          Email
          <input name="email" type="email" maxLength={254} />
        </label>
        <label>
          Notes
          <textarea name="notes" rows={3} maxLength={4000} />
        </label>
        <PendingSubmit className="primary-button">Add contact</PendingSubmit>
      </form>
    </FormDialog>
  );
}

export function EditContact({ record }: { record: typeof externalContact.$inferSelect }) {
  return (
    <FormDialog
      title="Edit contact"
      description={`Update the contact information for ${record.displayName}.`}
      trigger="Edit contact"
    >
      <form className="crm-form" action={updateContactAction}>
        <input type="hidden" name="contactId" value={record.personId} />
        <label>
          Name
          <input name="displayName" defaultValue={record.displayName} maxLength={160} required />
        </label>
        <label>
          Title
          <input name="title" defaultValue={record.title ?? ""} maxLength={160} />
        </label>
        <label>
          Email
          <input name="email" type="email" defaultValue={record.email ?? ""} maxLength={254} />
        </label>
        <label>
          Notes
          <textarea name="notes" defaultValue={record.notes} rows={3} maxLength={4000} />
        </label>
        <PendingSubmit className="primary-button">Save contact</PendingSubmit>
      </form>
      <form className="archive-inline" action={archiveContactAction}>
        <input type="hidden" name="contactId" value={record.personId} />
        <ConfirmSubmit description="This record will leave active views and remain available in history.">
          Archive contact
        </ConfirmSubmit>
      </form>
    </FormDialog>
  );
}
