import { DotsHorizontalIcon } from "@radix-ui/react-icons";
import type { ReactNode } from "react";

/** Destructive or rare row actions, kept out of line from quiet actions. */
export function MoreActions({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details className="more-actions">
      <summary aria-label={label}>
        <DotsHorizontalIcon aria-hidden="true" />
      </summary>
      <div className="more-actions-menu">{children}</div>
    </details>
  );
}
