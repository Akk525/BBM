"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon, PlusIcon } from "@radix-ui/react-icons";
import { type ReactNode, useCallback, useRef, useState } from "react";
import { FormDialogPendingContext } from "./form-state";

/** Hosts existing server-action forms without changing their submission contracts. */
export function FormDialog({
  title,
  description,
  trigger,
  triggerLabel,
  children,
  primary = false,
}: {
  title: string;
  description: string;
  trigger: string;
  triggerLabel?: string;
  children: ReactNode;
  primary?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const content = useRef<HTMLDivElement>(null);
  const [submitting, setSubmitting] = useState(false);
  const submitted = useRef(false);
  const reportPending = useCallback((pending: boolean, closeOnComplete = true) => {
    setSubmitting(pending);
    if (pending) submitted.current = true;
    else if (submitted.current) {
      submitted.current = false;
      if (closeOnComplete) setOpen(false);
    }
  }, []);
  return (
    <FormDialogPendingContext.Provider value={reportPending}>
      <Dialog.Root
        open={open}
        onOpenChange={(next) => {
          if (next || !submitting) setOpen(next);
        }}
      >
        <Dialog.Trigger asChild>
          <button
            className={`button ${primary ? "button-primary" : "button-secondary"}`}
            type="button"
            aria-label={triggerLabel}
          >
            {primary ? <PlusIcon aria-hidden="true" /> : null}
            {trigger}
          </button>
        </Dialog.Trigger>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            ref={content}
            className="dialog-content form-dialog"
            onEscapeKeyDown={(event) => {
              if (submitting) event.preventDefault();
            }}
            onPointerDownOutside={(event) => {
              if (submitting) event.preventDefault();
            }}
            onOpenAutoFocus={(event) => {
              const first = content.current?.querySelector<HTMLInputElement>(
                'input:not([type="hidden"]), select, textarea',
              );
              if (first) {
                event.preventDefault();
                first.focus();
              }
            }}
          >
            <div className="dialog-header">
              <Dialog.Title>{title}</Dialog.Title>
              <Dialog.Close asChild>
                <button
                  className="icon-button"
                  type="button"
                  disabled={submitting}
                  aria-label={`Close ${title.toLowerCase()}`}
                >
                  <Cross2Icon />
                </button>
              </Dialog.Close>
            </div>
            <Dialog.Description>{description}</Dialog.Description>
            {children}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </FormDialogPendingContext.Provider>
  );
}
