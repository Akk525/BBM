"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useEffect, useRef, useState } from "react";
import { ScrollRegion } from "./ui";
import { withParams } from "./url-params";

export type TableRow = { id: string; href: string; cells: ReactNode[] };

export function DataTable({
  caption,
  label,
  columns,
  rows,
  peek = false,
  className = "",
}: {
  caption: string;
  label: string;
  columns: string[];
  rows: TableRow[];
  peek?: boolean;
  className?: string;
}) {
  const router = useRouter();
  const path = usePathname() ?? "";
  const search = useSearchParams()?.toString() ?? "";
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
      <ScrollRegion label={`${label} rows`}>
        <table className={`data-table directory-table interactive-table ${className}`.trim()}>
          <caption className="sr-only">{caption}</caption>
          <thead>
            <tr>
              {columns.map((column) => (
                <th scope="col" key={column}>
                  {column}
                </th>
              ))}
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
