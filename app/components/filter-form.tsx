"use client";
import { MixerHorizontalIcon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { type FormEvent, type ReactNode, useEffect, useRef, useTransition } from "react";

export function FilterForm({
  children,
  action,
  compact = false,
  live = false,
}: { children: ReactNode; action: string; compact?: boolean; live?: boolean }) {
  const [pending, startTransition] = useTransition();
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<number | undefined>(undefined);

  const apply = () => {
    if (!form.current) return;
    const params = new URLSearchParams();
    for (const [name, value] of new FormData(form.current)) {
      if (typeof value === "string" && value !== "") params.append(name, value);
    }
    // Sorting belongs to the table, so filtering must not undo it.
    const sort = new URLSearchParams(window.location.search).get("sort");
    if (sort && !params.has("sort")) params.set("sort", sort);
    const query = params.toString();
    const url = `${action}${query ? `?${query}` : ""}`;
    startTransition(() =>
      live ? router.replace(url, { scroll: false }) : router.push(url, { scroll: false }),
    );
  };

  useEffect(() => {
    if (!live) return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (
        event.key !== "/" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        event.defaultPrevented
      )
        return;
      if (
        target.closest('input, textarea, select, [contenteditable]:not([contenteditable="false"])')
      )
        return;
      const search = form.current?.querySelector<HTMLInputElement>('input[type="search"]');
      if (!search) return;
      event.preventDefault();
      search.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [live]);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const onChange = (event: FormEvent<HTMLFormElement>) => {
    if (!live) return;
    window.clearTimeout(timer.current);
    const delay = (event.target as HTMLElement).tagName === "INPUT" ? 250 : 0;
    timer.current = window.setTimeout(apply, delay);
  };

  return (
    <form
      ref={form}
      className={compact ? "inline-filters" : "filter-bar"}
      method="get"
      action={action}
      onChange={onChange}
      onSubmit={(event) => {
        event.preventDefault();
        apply();
      }}
      aria-busy={pending}
    >
      <span className={compact || live ? "sr-only" : "filter-label"}>
        <MixerHorizontalIcon aria-hidden="true" />
        Filters
      </span>
      {children}
      <button
        className={`button button-secondary${live ? " sr-only" : ""}`}
        type="submit"
        disabled={pending}
      >
        {pending ? "Applying…" : "Apply filters"}
      </button>
    </form>
  );
}
