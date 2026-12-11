"use client";
import type { SearchResult } from "@/lib/workspace/command-search";
import * as Dialog from "@radix-ui/react-dialog";
import { MagnifyingGlassIcon } from "@radix-ui/react-icons";
import { useRouter } from "next/navigation";
import { useEffect, useId, useState } from "react";
import { filterDestinations, moveIndex } from "./command-model";

const KIND: Record<SearchResult["kind"], string> = {
  person: "Person",
  project: "Project",
  meeting: "Meeting",
  organization: "Organization",
  deal: "Deal",
};
type Option = { key: string; label: string; href: string; detail: string };

export function CommandMenu({
  open,
  onOpenChange,
  destinations,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  destinations: { label: string; href: string }[];
}) {
  const router = useRouter();
  const listId = useId();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);
  const [status, setStatus] = useState<"idle" | "loading" | "error">("idle");
  const [active, setActive] = useState(0);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        onOpenChange(!open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onOpenChange]);

  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setStatus("idle");
    }
  }, [open]);

  useEffect(() => {
    const q = query.trim();
    setActive(0);
    setResults([]);
    if (q.length < 2) {
      setStatus("idle");
      return;
    }
    setStatus("loading");
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setStatus("loading");
      try {
        const response = await fetch("/api/search", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ q }),
          signal: controller.signal,
        });
        if (!response.ok) throw new Error(`Search failed: ${response.status}`);
        const body = (await response.json()) as { results: SearchResult[] };
        setResults(body.results);
        setStatus("idle");
      } catch {
        if (!controller.signal.aborted) setStatus("error");
      }
    }, 150);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query]);

  const options: Option[] = [
    ...filterDestinations(destinations, query).map((entry) => ({
      key: `page:${entry.href}`,
      label: entry.label,
      href: entry.href,
      detail: "Go to",
    })),
    ...results.map((entry) => ({
      key: `${entry.kind}:${entry.id}`,
      label: entry.label,
      href: entry.href,
      detail: entry.detail ? `${KIND[entry.kind]} · ${entry.detail}` : KIND[entry.kind],
    })),
  ];
  useEffect(() => {
    setActive((current) => Math.min(current, Math.max(0, options.length - 1)));
  }, [options.length]);

  useEffect(() => {
    document.getElementById(`${listId}-${active}`)?.scrollIntoView({ block: "nearest" });
  }, [active, listId]);

  const choose = (option: Option | undefined) => {
    if (!option) return;
    onOpenChange(false);
    router.push(option.href);
  };

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content className="command-dialog" aria-describedby={undefined}>
          <Dialog.Title className="sr-only">Search or jump to</Dialog.Title>
          <div className="command-input">
            <MagnifyingGlassIcon aria-hidden="true" />
            <input
              role="combobox"
              aria-expanded="true"
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={options[active] ? `${listId}-${active}` : undefined}
              aria-label="Search people, projects, meetings and pages"
              placeholder="Search people, projects, meetings…"
              value={query}
              onChange={(event) => {
                setResults([]);
                setQuery(event.target.value);
              }}
              onKeyDown={(event) => {
                if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                  event.preventDefault();
                  setActive((current) =>
                    moveIndex(current, event.key === "ArrowDown" ? 1 : -1, options.length),
                  );
                } else if (event.key === "Enter") {
                  event.preventDefault();
                  choose(options[active]);
                }
              }}
            />
            <kbd className="command-kbd">Esc</kbd>
          </div>
          {/* biome-ignore lint/a11y/useFocusableInteractive: APG combobox */}
          {/* biome-ignore lint/a11y/useSemanticElements: APG combobox */}
          {/* biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: APG combobox */}
          <ul className="command-list" id={listId} role="listbox" aria-label="Results">
            {options.map((option, index) => (
              // biome-ignore lint/a11y/useKeyWithClickEvents: APG combobox, keyboard on input
              // biome-ignore lint/a11y/useFocusableInteractive: APG combobox, keyboard on input
              <li
                key={option.key}
                id={`${listId}-${index}`}
                // biome-ignore lint/a11y/useSemanticElements: APG combobox, keyboard on input
                // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: APG combobox, keyboard on input
                role="option"
                aria-selected={index === active}
                className="command-item"
                onMouseDown={(event) => event.preventDefault()}
                onMouseMove={() => setActive(index)}
                onClick={() => choose(option)}
              >
                <span>{option.label}</span>
                <small>{option.detail}</small>
              </li>
            ))}
          </ul>
          <p className="command-status" aria-live="polite">
            {status === "loading"
              ? "Searching…"
              : status === "error"
                ? "Search is unavailable. Pages above still work."
                : query.trim().length >= 2 && options.length === 0
                  ? "Nothing you can access matches."
                  : ""}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
