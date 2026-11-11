"use client";
import { type ReactNode, useContext, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { FormDialogPendingContext } from "./form-state";
export function PendingSubmit({
  children,
  className,
  pendingLabel = "Saving…",
}: { children: ReactNode; className?: string; pendingLabel?: string }) {
  const { pending } = useFormStatus();
  const reportPending = useContext(FormDialogPendingContext);
  useEffect(() => {
    reportPending?.(pending);
  }, [pending, reportPending]);
  return (
    <button type="submit" className={className} disabled={pending} aria-busy={pending}>
      {pending ? pendingLabel : children}
    </button>
  );
}
