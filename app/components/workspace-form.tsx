"use client";
import { type ReactNode, useActionState, useContext, useEffect } from "react";
import { FormDialogPendingContext } from "./form-state";
export type FormResult = { error?: string; success?: boolean };
export function WorkspaceForm({
  action,
  children,
  label = "Save",
  submitLabel,
  className = "crm-form",
}: {
  action: (state: FormResult, data: FormData) => Promise<FormResult>;
  children: ReactNode;
  label?: string;
  submitLabel?: string;
  className?: string;
}) {
  const [result, submit, pending] = useActionState(action, {});
  const report = useContext(FormDialogPendingContext);
  useEffect(() => {
    report?.(pending, !result.error);
  }, [pending, result.error, report]);
  return (
    <form action={submit} className={className} aria-busy={pending}>
      <fieldset disabled={pending}>{children}</fieldset>
      {result.error ? (
        <p role="alert" className="form-error">
          {result.error}
        </p>
      ) : null}
      <button
        type="submit"
        className="button button-primary"
        disabled={pending}
        aria-label={pending ? undefined : submitLabel}
      >
        {pending ? "Saving…" : label}
      </button>
    </form>
  );
}
