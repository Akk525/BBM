"use client";
import { ArrowDownIcon, ArrowUpIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";
import { DirectorySearch, EmptyState, ScrollRegion } from "./ui";
export type WorkspaceRow = {
  id: string;
  href?: string;
  search: string;
  cells: ReactNode[];
  sort: string[];
  filters?: Record<string, string | string[]>;
};
export function WorkspaceDirectory({
  label,
  columns,
  rows,
  filters = [],
  defaultSort = "0",
}: {
  label: string;
  defaultSort?: string;
  columns: string[];
  rows: WorkspaceRow[];
  filters?: { key: string; label: string; options: { value: string; label: string }[] }[];
}) {
  const params = useSearchParams();
  const search = params?.get("q") ?? "";
  const sort = params?.get("sort") ?? defaultSort;
  const index = Math.max(
    0,
    Math.min(columns.length - 1, Number.parseInt(sort.replace("-", ""), 10) || 0),
  );
  const reverse = sort.startsWith("-");
  const update = (key: string, value: string) => {
    const next = new URLSearchParams(window.location.search);
    if (value) next.set(key, value);
    else next.delete(key);
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${next.size ? `?${next}` : ""}`,
    );
  };
  const visible = rows
    .filter(
      (row) =>
        row.search.toLowerCase().includes(search.trim().toLowerCase()) &&
        filters.every(
          (filter) =>
            !params?.get(filter.key) ||
            [row.filters?.[filter.key]].flat().includes(params.get(filter.key) ?? ""),
        ),
    )
    .sort(
      (a, b) =>
        (reverse ? -1 : 1) *
        (a.sort[index] ?? "").localeCompare(b.sort[index] ?? "", undefined, { numeric: true }),
    );
  return (
    <section className="directory workspace-directory" aria-label={label}>
      <div className="directory-toolbar">
        <DirectorySearch
          label={`Search ${label.toLowerCase()}`}
          placeholder={`Search ${label.toLowerCase()}…`}
          value={search}
          onChange={(v) => update("q", v)}
        />
        {filters.map((filter) => (
          <label key={filter.key}>
            <span className="sr-only">{filter.label}</span>
            <select
              aria-label={filter.label}
              value={params?.get(filter.key) ?? ""}
              onChange={(e) => update(filter.key, e.target.value)}
            >
              <option value="">{filter.label}</option>
              {filter.options.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </label>
        ))}
        <label className="mobile-directory-sort">
          <span className="sr-only">Sort {label.toLowerCase()}</span>
          <select
            aria-label={`Sort ${label.toLowerCase()}`}
            value={sort}
            onChange={(e) => update("sort", e.target.value)}
          >
            {columns
              .filter((v) => v !== "Actions")
              .map((column, i) => (
                <optgroup key={column} label={column}>
                  <option value={String(i)}>{column}: ascending</option>
                  <option value={`-${i}`}>{column}: descending</option>
                </optgroup>
              ))}
          </select>
        </label>
      </div>
      <div className="data-panel">
        {visible.length ? (
          <ScrollRegion label={label}>
            <table className="data-table directory-table">
              <caption className="sr-only">{label}</caption>
              <thead>
                <tr>
                  {columns.map((column, i) => (
                    <th
                      scope="col"
                      key={column}
                      aria-sort={index === i ? (reverse ? "descending" : "ascending") : undefined}
                    >
                      {column === "Actions" ? (
                        <span className="sr-only">Actions</span>
                      ) : (
                        <button
                          type="button"
                          className="sort-button"
                          onClick={() =>
                            update("sort", index === i && !reverse ? `-${i}` : String(i))
                          }
                        >
                          {column}
                          {index === i ? (
                            reverse ? (
                              <ArrowDownIcon aria-hidden="true" />
                            ) : (
                              <ArrowUpIcon aria-hidden="true" />
                            )
                          ) : null}
                        </button>
                      )}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {visible.map((row) => (
                  <tr key={row.id}>
                    {row.cells.map((cell, i) =>
                      i === 0 ? (
                        <th scope="row" key={columns[i]}>
                          {row.href ? (
                            <Link className="workspace-row-link" href={row.href}>
                              {cell}
                            </Link>
                          ) : (
                            cell
                          )}
                        </th>
                      ) : (
                        <td data-label={columns[i]} key={columns[i]}>
                          {cell}
                        </td>
                      ),
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState
            subject={label}
            title={rows.length ? "No matching records" : `No ${label.toLowerCase()} yet`}
            description={
              rows.length
                ? "Try a different search or filter."
                : ((
                    {
                      Tasks:
                        "Your assigned tasks will appear here, with ownership and due dates in one place.",
                      Approvals: "Tasks awaiting review appear here when you manage their project.",
                      Projects:
                        "Projects you can access will appear here, with their vertical, status and lead.",
                      Teams:
                        "Teams you belong to will appear here. Leadership can view all organization teams.",
                      Meetings:
                        "Keep meeting notes, decisions and follow-up work connected in one place.",
                      Decisions: "Decisions recorded in meetings you can access will appear here.",
                      "Action items":
                        "Meeting action items appear here when you can also access their project.",
                      Documents:
                        "Keep your team’s guides, proposals and resources connected. Documents you can access will appear here.",
                      "Follow-ups": "Follow-ups you own will appear here when a date is scheduled.",
                    } as Record<string, string>
                  )[label] ?? "Records you can access will appear here once they are added.")
            }
            action={
              !rows.length && label === "Tasks" ? (
                <Link className="button button-secondary" href="/projects">
                  Browse projects
                </Link>
              ) : rows.length ? (
                <button
                  type="button"
                  className="button button-secondary"
                  onClick={() => {
                    const next = new URLSearchParams(window.location.search);
                    next.delete("q");
                    for (const filter of filters) next.delete(filter.key);
                    window.history.replaceState(
                      null,
                      "",
                      `${window.location.pathname}${next.size ? `?${next}` : ""}`,
                    );
                  }}
                >
                  Clear filters
                </button>
              ) : undefined
            }
          />
        )}
      </div>
      <div className="directory-footer">
        <output>
          {visible.length} of {rows.length} records
        </output>
      </div>
    </section>
  );
}
