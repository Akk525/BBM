"use client";
import { ArrowDownIcon, ArrowUpIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ScrollRegion } from "./ui";
import { withParams } from "./url-params";

/** `sort` holds one comparable text per column; tables whose rows omit it are not sortable. */
export type TableRow = { id: string; href: string; cells: ReactNode[]; sort?: string[] };

/** "2" sorts by the third column, "-2" reverses it. Anything else is ignored. */
function parseSort(value: string | null | undefined, columns: number) {
  const match = /^(-?)(\d+)$/.exec(value ?? "");
  const index = match ? Number(match[2]) : -1;
  return match && index < columns ? { index, descending: match[1] === "-" } : null;
}

/** Empty values stay last in both directions, so unscheduled records never lead the list. */
function sortRows(rows: TableRow[], sort: ReturnType<typeof parseSort>) {
  if (!sort) return rows;
  return [...rows].sort((a, b) => {
    const left = a.sort?.[sort.index] ?? "";
    const right = b.sort?.[sort.index] ?? "";
    if (!left || !right) return left === right ? 0 : left ? -1 : 1;
    const order = left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" });
    return sort.descending ? -order : order;
  });
}

export function DataTable({
  caption,
  label,
  columns,
  rows: unsorted,
  peek = false,
  defaultSort,
  className = "",
}: {
  caption: string;
  label: string;
  columns: string[];
  rows: TableRow[];
  peek?: boolean;
  defaultSort?: string;
  className?: string;
}) {
  const router = useRouter();
  const path = usePathname() ?? "";
  const search = useSearchParams()?.toString() ?? "";
  const requested = new URLSearchParams(search).get("sort");
  const sortable = unsorted.some((row) => row.sort);
  const sort = sortable
    ? (parseSort(requested, columns.length) ?? parseSort(defaultSort, columns.length))
    : null;
  const rows = sortRows(unsorted, sort);
  // Rows are already here, so sorting only rewrites the address.
  const setSort = (value: string) =>
    window.history.replaceState(null, "", `${path}${withParams(search, { sort: value || null })}`);
  const [focusIndex, setFocus] = useState(0);
  const focus = Math.min(focusIndex, Math.max(0, rows.length - 1));
  const lastOpened = useRef<string | null>(null);
  const body = useRef<HTMLTableSectionElement>(null);
  const peeked = new URLSearchParams(search).get("peek");
  const target = (row: TableRow) =>
    peek ? `${path}${withParams(search, { peek: row.id })}` : row.href;

  useEffect(() => {
    if (peeked || !lastOpened.current) return;
    body.current
      ?.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(lastOpened.current)}"]`)
      ?.focus();
    lastOpened.current = null;
  }, [peeked]);

  const open = (row: TableRow) => {
    lastOpened.current = row.id;
    router.push(target(row), { scroll: false });
  };
  const onKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, index: number) => {
    const row = rows[index];
    if (!row || event.target !== event.currentTarget) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const next = Math.min(
        rows.length - 1,
        Math.max(0, index + (event.key === "ArrowDown" ? 1 : -1)),
      );
      setFocus(next);
      body.current?.querySelectorAll<HTMLElement>("tr[data-row-id]")[next]?.focus();
    } else if (event.key === "Enter") {
      event.preventDefault();
      router.push(row.href);
    } else if (event.key === " ") {
      event.preventDefault();
      open(row);
    }
  };

  return (
    <section className="data-panel" aria-label={label}>
      {sortable ? (
        <label className="mobile-directory-sort">
          <select
            aria-label={`Sort ${label}`}
            value={sort ? `${sort.descending ? "-" : ""}${sort.index}` : ""}
            onChange={(event) => setSort(event.target.value)}
          >
            {sort ? null : <option value="">Sort by…</option>}
            {columns.map((column, index) => (
              <optgroup key={column} label={column}>
                <option value={String(index)}>{column}: ascending</option>
                <option value={`-${index}`}>{column}: descending</option>
              </optgroup>
            ))}
          </select>
        </label>
      ) : null}
      <ScrollRegion label={`${label} rows`}>
        <table className={`data-table directory-table interactive-table ${className}`.trim()}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column, index) => {
                if (!sortable)
                  return (
                    <th scope="col" key={column}>
                      {column}
                    </th>
                  );
                const active = sort?.index === index ? sort : null;
                const Arrow = active?.descending ? ArrowDownIcon : ArrowUpIcon;
                return (
                  <th
                    scope="col"
                    key={column}
                    aria-sort={
                      active ? (active.descending ? "descending" : "ascending") : undefined
                    }
                  >
                    <button
                      type="button"
                      className="sort-button"
                      onClick={() =>
                        setSort(active && !active.descending ? `-${index}` : String(index))
                      }
                    >
                      {column}
                      {active ? <Arrow aria-hidden="true" /> : null}
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody ref={body}>
            {rows.map((row, index) => (
              <tr
                key={row.id}
                data-row-id={row.id}
                tabIndex={index === focus ? 0 : -1}
                aria-current={peeked === row.id ? "true" : undefined}
                onFocus={() => setFocus(index)}
                onKeyDown={(event) => onKeyDown(event, index)}
                onClick={(event) => {
                  if ((event.target as HTMLElement).closest("a, button, input, select, summary"))
                    return;
                  open(row);
                }}
              >
                {row.cells.map((cell, cellIndex) =>
                  cellIndex === 0 ? (
                    <th scope="row" key={columns[cellIndex]}>
                      <Link className="row-primary" href={target(row)} scroll={false} tabIndex={-1}>
                        {cell}
                      </Link>
                    </th>
                  ) : (
                    <td key={columns[cellIndex]} data-label={columns[cellIndex]}>
                      {cell}
                    </td>
                  ),
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </ScrollRegion>
    </section>
  );
}
