"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { type ReactNode, useRef, useState } from "react";
import { useFormStatus } from "react-dom";

/** Keeps the original form action and submits through its normal submit event. */
export function ConfirmSubmit({
  children,
  description,
  className,
}: { children: ReactNode; description: string; className?: string }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const cancel = useRef<HTMLButtonElement>(null);
  const { pending } = useFormStatus();
  return (
    <>
      <button
        ref={button}
        className={className ?? "danger-button"}
        type="submit"
        disabled={pending}
        onClick={(event) => {
          event.preventDefault();
          setOpen(true);
        }}
      >
        {pending ? "Archiving…" : children}
      </button>
      <Dialog.Root open={open} onOpenChange={setOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              cancel.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              button.current?.focus();
            }}
          >
            <Dialog.Title>{children}?</Dialog.Title>
            <Dialog.Description>{description}</Dialog.Description>
            <div className="dialog-actions">
              <Dialog.Close asChild>
                <button ref={cancel} className="button button-secondary" type="button">
                  Cancel
                </button>
              </Dialog.Close>
              <button
                className="button button-danger"
                type="button"
                onClick={() => {
                  setOpen(false);
                  button.current?.form?.requestSubmit();
                }}
              >
                Confirm archive
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
