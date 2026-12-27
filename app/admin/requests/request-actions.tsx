import { adminAction } from "@/app/admin/actions";
import { FormDialog } from "@/app/components/form-dialog";
import { WorkspaceForm } from "@/app/components/workspace-form";

export function RequestActions({ id, name }: { id: string; name: string }) {
  return (
    <div className="request-actions">
      <FormDialog
        title={`Approve ${name}?`}
        trigger="Approve"
        triggerLabel={`Approve ${name}'s request`}
        description="Creates a member account for this wallet with the Member permission. They get in by signing in again. Add verticals or change the permission from Access."
      >
        <WorkspaceForm action={adminAction} label="Approve request">
          <input type="hidden" name="operation" value="approve_request" />
          <input type="hidden" name="requestId" value={id} />
        </WorkspaceForm>
      </FormDialog>
      <FormDialog
        title={`Deny ${name}?`}
        trigger="Deny"
        triggerLabel={`Deny ${name}'s request`}
        description="No account is created. The request is kept, and this wallet can submit another one."
      >
        <WorkspaceForm action={adminAction} label="Deny request">
          <input type="hidden" name="operation" value="deny_request" />
          <input type="hidden" name="requestId" value={id} />
        </WorkspaceForm>
      </FormDialog>
    </div>
  );
}
