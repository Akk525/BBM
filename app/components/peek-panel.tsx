"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon, EnterFullScreenIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

/** A URL-addressable side panel: the page renders it when `?peek=` names a visible row. */
export function PeekPanel({
  title,
  subtitle,
  fullHref,
  closeHref,
  children,
}: { title: string; subtitle?: string; fullHref: string; closeHref: string; children: ReactNode }) {
  const router = useRouter();
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => !open && router.replace(closeHref, { scroll: false })}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="peek-overlay" />
        <Dialog.Content className="peek-panel">
          <header className="peek-header">
            <div>
              <Dialog.Title>{title}</Dialog.Title>
              {subtitle ? <Dialog.Description>{subtitle}</Dialog.Description> : null}
            </div>
            <Link className="button button-secondary" href={fullHref}>
              <EnterFullScreenIcon aria-hidden="true" />
              Open record
            </Link>
            <Dialog.Close asChild>
              <button className="icon-button" type="button" aria-label="Close preview">
                <Cross2Icon />
              </button>
            </Dialog.Close>
          </header>
          <div className="peek-body">{children}</div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
