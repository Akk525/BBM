"use client";
import { unstable_rethrow } from "next/navigation";
import { type ReactNode, useActionState, useContext, useEffect, useRef } from "react";
import { HopDots } from "./blocks";
import { FormDialogPendingContext } from "./form-state";
export type FormResult = { error?: string; success?: boolean };
/**
 * Services report their own failures. This covers a request that never gave an answer, which would
 * otherwise replace the whole page. The record may exist by then, so the text says to check first.
 */
const UNCONFIRMED =
  "Could not confirm this save. Check your connection and whether the record already appears, then try again.";
/** Taking something away always looks the same, wherever it is offered. */
const TAKES_AWAY = /^(Archive|Delete|Deny|Remove|Revoke)\b/;
export function WorkspaceForm({
  action,
  children,
  label = "Save",
  submitLabel,
  className = "crm-form",
  tone,
}: {
  action: (state: FormResult, data: FormData) => Promise<FormResult>;
  children: ReactNode;
  label?: string;
  submitLabel?: string;
  className?: string;
  /** Leave out to follow the house rule: quiet in a row, a warning for removals, else primary. */
  tone?: "primary" | "secondary" | "danger";
}) {
  const kind =
    tone ??
    (/inline-workspace-form|stage-quick-edit/.test(className)
      ? "secondary"
      : TAKES_AWAY.test(label)
        ? "danger"
        : "primary");
  const form = useRef<HTMLFormElement>(null);
  const failed = useRef(false);
  const [result, submit, pending] = useActionState(
    async (state: FormResult, data: FormData): Promise<FormResult> => {
      let next: FormResult;
      try {
        next = await action(state, data);
      } catch (error) {
        // Redirects travel as errors and belong to the router.
        unstable_rethrow(error);
        next = { error: UNCONFIRMED };
      }
      failed.current = Boolean(next.error);
      return next;
    },
    {},
  );
  // React resets the form after every action. Keep what was typed when the save failed. React's own
  // handlers are off while it does this, so onReset would not run.
  useEffect(() => {
    const element = form.current;
    const keepText = (event: Event) => {
      if (failed.current) event.preventDefault();
    };
    element?.addEventListener("reset", keepText);
    return () => element?.removeEventListener("reset", keepText);
  }, []);
  const report = useContext(FormDialogPendingContext);
  useEffect(() => {
    report?.(pending, !result.error);
  }, [pending, result.error, report]);
  return (
    <form ref={form} action={submit} className={className} aria-busy={pending}>
      <fieldset disabled={pending}>{children}</fieldset>
      {result.error ? (
        <p role="alert" className="form-error">
          {result.error}
        </p>
      ) : null}
      <button
        type="submit"
        className={`button button-${kind}`}
        disabled={pending}
        aria-label={pending ? undefined : submitLabel}
      >
        {pending ? (
          <>
            <HopDots /> Saving…
          </>
        ) : (
          label
        )}
      </button>
    </form>
  );
}
