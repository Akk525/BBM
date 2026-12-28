"use client";

import {
  Avatar,
  Badge,
  DirectorySearch,
  DirectorySort,
  EmptyState,
  ScrollRegion,
} from "@/app/components/ui";
import * as Dialog from "@radix-ui/react-dialog";
import {
  ArrowDownIcon,
  ArrowTopRightIcon,
  ArrowUpIcon,
  Cross2Icon,
  ViewVerticalIcon,
} from "@radix-ui/react-icons";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useRef, useState } from "react";

type OrganizationRow = {
  id: string;
  name: string;
  description: string;
  website: string | null;
  relationshipOwnerId: string | null;
  createdAt: string;
};
function websiteHost(value: string) {
  try {
    return new URL(value).hostname;
  } catch {
    return value;
  }
}
export function OrganizationDirectory({
  records,
  owners,
  archived,
}: {
  records: OrganizationRow[];
  owners: { id: string; displayName: string }[];
  archived: boolean;
}) {
  const params = useSearchParams();
  const search = params?.get("q") ?? "";
  const owner = params?.get("owner") ?? "";
  const descending = params?.get("sort") === "desc";
  const updateFilters = (updates: Record<string, string>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(updates)) {
      if (value) next.set(key, value);
      else next.delete(key);
    }
    window.history.replaceState(null, "", `/organizations${next.size ? `?${next}` : ""}`);
  };
  const recordHref = (id: string) => {
    const returnTo = `/organizations${params?.size ? `?${params}` : ""}`;
    return `/organizations/${id}?returnTo=${encodeURIComponent(returnTo)}`;
  };
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const inspectionTrigger = useRef<HTMLButtonElement | null>(null);
  const selected = records.find((record) => record.id === selectedId);
  const ownerName = (record: OrganizationRow) =>
    owners.find((person) => person.id === record.relationshipOwnerId)?.displayName ??
    (record.relationshipOwnerId ? "Unavailable owner" : "Unassigned");
  const visible = records
    .filter(
      (record) =>
        `${record.name} ${record.description} ${record.website ?? ""}`
          .toLowerCase()
          .includes(search.trim().toLowerCase()) &&
        (!owner ||
          (owner === "unassigned"
            ? !record.relationshipOwnerId
            : record.relationshipOwnerId === owner)),
    )
    .sort((a, b) => (descending ? -1 : 1) * a.name.localeCompare(b.name));
  return (
    <Dialog.Root
      open={Boolean(selected)}
      onOpenChange={(open) => {
        if (!open) setSelectedId(null);
      }}
    >
      <section className="directory relationship-directory" aria-label="Relationship directory">
        <div className="directory-toolbar">
          <DirectorySearch
            label="Search relationships"
            placeholder="Search relationships…"
            value={search}
            onChange={(q) => updateFilters({ q })}
          />
          <label>
            <span className="sr-only">Relationship owner</span>
            <select
              aria-label="Relationship owner"
              value={owner}
              onChange={(event) => updateFilters({ owner: event.target.value })}
            >
              <option value="">All owners</option>
              <option value="unassigned">Unassigned</option>
              {owners.map((person) => (
                <option key={person.id} value={person.id}>
                  {person.displayName}
                </option>
              ))}
            </select>
          </label>
          <DirectorySort
            label="Sort relationships"
            descending={descending}
            onChange={(value) => updateFilters({ sort: value ? "desc" : "" })}
          />
        </div>
        <div className="data-panel">
          {visible.length ? (
            <ScrollRegion label="Partner organizations">
              <table className="data-table directory-table">
                <caption className="sr-only">
                  {archived ? "Archived" : "Active"} partner organizations
                </caption>
                <thead>
                  <tr>
                    <th scope="col" aria-sort={descending ? "descending" : "ascending"}>
                      <button
                        className="sort-button"
                        type="button"
                        onClick={() => updateFilters({ sort: descending ? "" : "desc" })}
                      >
                        Organization {descending ? <ArrowDownIcon /> : <ArrowUpIcon />}
                      </button>
                    </th>
                    <th scope="col">Website</th>
                    <th scope="col">Owner</th>
                    <th scope="col">Added (UTC)</th>
                    <th scope="col">Status</th>
                    <th scope="col">
                      <span className="sr-only">Quick inspection</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {visible.map((record) => (
                    <tr key={record.id}>
                      <th scope="row">
                        <Link
                          className="person-cell record-name relationship-record-link"
                          href={recordHref(record.id)}
                          aria-label={`Open ${record.name}`}
                        >
                          <Avatar name={record.name} />
                          <span>
                            <strong>{record.name}</strong>
                            <small>{record.description || "Organization"}</small>
                          </span>
                        </Link>
                      </th>
                      <td data-label="Website">
                        {record.website && /^https?:\/\//.test(record.website) ? (
                          <a
                            className="website-link"
                            href={record.website}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            {websiteHost(record.website)}
                            <ArrowTopRightIcon aria-hidden="true" />
                          </a>
                        ) : (
                          <span className="muted">Not provided</span>
                        )}
                      </td>
                      <td data-label="Owner">
                        <span className="owner-cell">
                          <Avatar name={ownerName(record)} />
                          {ownerName(record)}
                        </span>
                      </td>
                      <td data-label="Added (UTC)" className="date-cell">
                        <time dateTime={record.createdAt}>
                          {new Date(record.createdAt).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                            timeZone: "UTC",
                          })}
                        </time>
                      </td>
                      <td data-label="Status">
                        <Badge>{archived ? "Archived" : "Active"}</Badge>
                      </td>
                      <td data-label="Quick inspection" className="inspection-cell">
                        <button
                          type="button"
                          className="icon-button inspect-relationship"
                          title={`Inspect ${record.name}`}
                          aria-label={`Inspect ${record.name}`}
                          onClick={(event) => {
                            inspectionTrigger.current = event.currentTarget;
                            setSelectedId(record.id);
                          }}
                        >
                          <ViewVerticalIcon aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </ScrollRegion>
          ) : (
            <EmptyState
              title={
                records.length
                  ? "No relationships found"
                  : archived
                    ? "No archived relationships"
                    : "No relationships yet"
              }
              description={
                records.length
                  ? "Try another search or owner."
                  : archived
                    ? "Archived organizations remain available here with their history."
                    : "Add an organization to begin tracking contacts and opportunities."
              }
              action={
                records.length ? (
                  <button
                    className="button button-secondary"
                    type="button"
                    onClick={() => {
                      updateFilters({ q: "", owner: "" });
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
            {visible.length} of {records.length} organizations
          </output>
          <span>
            {archived ? "Archived records are retained." : "Manually maintained relationships"}
          </span>
        </div>
      </section>
      <Dialog.Portal>
        <Dialog.Overlay className="drawer-overlay" />
        <Dialog.Content
          className="record-drawer relationship-inspector"
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            inspectionTrigger.current?.focus();
          }}
        >
          <div className="record-drawer-header">
            <span className="eyebrow">Relationship</span>
            <Dialog.Close asChild>
              <button
                type="button"
                className="icon-button"
                aria-label="Close relationship inspection"
              >
                <Cross2Icon aria-hidden="true" />
              </button>
            </Dialog.Close>
          </div>
          <div className="relationship-inspector-title">
            <Avatar name={selected?.name ?? "Organization"} />
            <Dialog.Title>{selected?.name}</Dialog.Title>
          </div>
          <Dialog.Description className="drawer-description">
            {selected?.description || "No description provided."}
          </Dialog.Description>
          {selected ? (
            <section className="relationship-properties" aria-label="Relationship properties">
              <h3>Properties</h3>
              <dl>
                <div>
                  <dt>Owner</dt>
                  <dd>{ownerName(selected)}</dd>
                </div>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <Badge>{archived ? "Archived" : "Active"}</Badge>
                  </dd>
                </div>
                <div>
                  <dt>Added (UTC)</dt>
                  <dd>
                    <time dateTime={selected.createdAt}>{selected.createdAt.slice(0, 10)}</time>
                  </dd>
                </div>
                <div>
                  <dt>Website</dt>
                  <dd>
                    {selected.website && /^https?:\/\//.test(selected.website) ? (
                      <a
                        className="website-link"
                        href={selected.website}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {websiteHost(selected.website)}
                        <ArrowTopRightIcon aria-hidden="true" />
                      </a>
                    ) : (
                      "Not provided"
                    )}
                  </dd>
                </div>
              </dl>
            </section>
          ) : null}
          <div className="record-drawer-footer">
            <Dialog.Close asChild>
              <button className="button button-secondary" type="button">
                Close
              </button>
            </Dialog.Close>
            <Link
              className="button button-primary"
              href={recordHref(selected?.id ?? "")}
              onClick={() => setSelectedId(null)}
            >
              Open record <ArrowTopRightIcon aria-hidden="true" />
            </Link>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
