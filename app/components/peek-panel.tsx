"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { Cross2Icon, EnterFullScreenIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { withParams } from "./url-params";

/** A URL-addressable side panel: the page renders it when `?peek=` names a visible row. */
export function PeekPanel({
  title,
  subtitle,
  fullHref,
  fullLabel = "Open record",
  actions,
  children,
}: {
  title: string;
  subtitle?: string;
  fullHref: string;
  fullLabel?: string;
  /** Common edits, shown only to people allowed to make them. */
  actions?: ReactNode;
  children: ReactNode;
}) {
  const router = useRouter();
  const path = usePathname() ?? "";
  const search = useSearchParams()?.toString() ?? "";
  // Closing keeps the view, filters and sort that were in the address.
  const close = () =>
    router.replace(`${path}${withParams(search, { peek: null })}`, { scroll: false });
  return (
    <Dialog.Root open onOpenChange={(open) => !open && close()}>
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
              {fullLabel}
            </Link>
            <Dialog.Close asChild>
              <button className="icon-button" type="button" aria-label="Close preview">
                <Cross2Icon />
              </button>
            </Dialog.Close>
          </header>
          <div className="peek-body">{children}</div>
          {actions ? <footer className="peek-actions">{actions}</footer> : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
