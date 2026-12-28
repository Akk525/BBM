import { FormDialog } from "@/app/components/form-dialog";
import { PendingSubmit } from "@/app/components/pending-submit";
import { createOrganizationAction } from "@/app/crm-actions";

export function CreateOrganization() {
  return (
    <FormDialog
      primary
      trigger="New relationship"
      title="New relationship"
      description="Add an organization to the shared relationship directory."
    >
      <form className="crm-form" action={createOrganizationAction}>
        <label>
          Name
          <input name="name" maxLength={160} required autoComplete="organization" />
        </label>
        <label>
          Website
          <input name="website" type="url" placeholder="https://" />
        </label>
        <label>
          Description
          <textarea name="description" rows={3} maxLength={4000} />
        </label>
        <div className="form-actions">
          <PendingSubmit className="primary-button">Create organization</PendingSubmit>
        </div>
      </form>
    </FormDialog>
  );
}
