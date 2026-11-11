"use client";
import { MixerHorizontalIcon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { type ReactNode, useTransition } from "react";
export function FilterForm({
  children,
  action,
  compact = false,
}: { children: ReactNode; action: string; compact?: boolean }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  return (
    <form
      className={compact ? "inline-filters" : "filter-bar"}
      method="get"
      action={action}
      onSubmit={(event) => {
        event.preventDefault();
        const params = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          if (typeof value === "string") params.append(name, value);
        }
        startTransition(() => router.push(`${action}?${params.toString()}`, { scroll: false }));
      }}
      aria-busy={pending}
    >
      <span className={compact ? "sr-only" : "filter-label"}>
        <MixerHorizontalIcon aria-hidden="true" />
        Filters
      </span>
      {children}
      <button className="button button-secondary" type="submit" disabled={pending}>
        {pending ? "Applying…" : "Apply filters"}
      </button>
    </form>
  );
}
