"use client";

import { DotsHorizontalIcon } from "@radix-ui/react-icons";
import { type ReactNode, useEffect, useRef, useState } from "react";

const DIALOG = '[role="dialog"], [role="alertdialog"], .dialog-overlay';

/** Destructive or rare row actions, kept out of line from quiet actions. */
export function MoreActions({ label, children }: { label: string; children: ReactNode }) {
  const details = useRef<HTMLDetailsElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Element | null;
      // Dialogs opened from the menu render in a portal outside <details>.
      if (!target || details.current?.contains(target) || target.closest(DIALOG)) return;
      setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const active = document.activeElement;
      if (!active || !details.current?.contains(active) || active.closest(DIALOG)) return;
      setOpen(false);
      details.current?.querySelector("summary")?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  return (
    <details
      className="more-actions"
      ref={details}
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary aria-label={label}>
        <DotsHorizontalIcon aria-hidden="true" />
      </summary>
      <div className="more-actions-menu">{children}</div>
    </details>
  );
}
