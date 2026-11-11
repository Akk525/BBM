"use client";
import {
  Avatar,
  Badge,
  DirectorySearch,
  DirectorySort,
  EmptyState,
  ScrollRegion,
} from "@/app/components/ui";
import { ArrowDownIcon, ArrowUpIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import { type ReactNode, useState } from "react";

type PipelineRow = {
  id: string;
  title: string;
  stage: string;
  organizationName: string;
  organizationId: string;
  ownerName: string | null;
  nextFollowUp: string | null;
};
export function PipelineDirectory({
  items,
  children,
  today,
}: { items: PipelineRow[]; children: ReactNode; today: string }) {
  const [search, setSearch] = useState("");
  const [descending, setDescending] = useState(false);
  const visible = items
    .filter((item) =>
      `${item.title} ${item.organizationName} ${item.ownerName ?? ""}`
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) => (descending ? -1 : 1) * a.title.localeCompare(b.title));
  return (
    <section className="directory" aria-label="Opportunity pipeline">
      <div className="directory-toolbar">
        <DirectorySearch
          value={search}
          onChange={setSearch}
          label="Search opportunities"
          placeholder="Search opportunities…"
        />
        {children}
        <DirectorySort
          label="Sort opportunities"
          descending={descending}
          onChange={setDescending}
        />
      </div>
      <div className="data-panel">
        {visible.length ? (
          <ScrollRegion label="Matching opportunities">
            <table className="data-table directory-table">
              <caption className="sr-only">Opportunities matching the pipeline filters</caption>
              <thead>
                <tr>
                  <th scope="col" aria-sort={descending ? "descending" : "ascending"}>
                    <button
                      className="sort-button"
                      type="button"
                      onClick={() => setDescending((value) => !value)}
                    >
                      Opportunity {descending ? <ArrowDownIcon /> : <ArrowUpIcon />}
                    </button>
                  </th>
                  <th scope="col">Organization</th>
                  <th scope="col">Owner</th>
                  <th scope="col">Stage</th>
                  <th scope="col">Follow-up</th>
                </tr>
              </thead>
              <tbody>
                {visible.map((item) => (
                  <tr key={item.id}>
                    <th scope="row">
                      <Link className="record-name" href={`/crm/opportunities/${item.id}`}>
                        {item.title}
                      </Link>
                    </th>
                    <td data-label="Organization">
                      <Link className="subtle-link" href={`/crm/${item.organizationId}`}>
                        {item.organizationName}
                      </Link>
                    </td>
                    <td data-label="Owner">
                      {item.ownerName ? (
                        <span className="owner-cell">
                          <Avatar name={item.ownerName} />
                          {item.ownerName}
                        </span>
                      ) : (
                        <span className="muted">Unassigned</span>
                      )}
                    </td>
                    <td data-label="Stage">
                      <Badge tone={item.stage === "active" ? "accent" : "neutral"}>
                        {item.stage.replaceAll("_", " ")}
                      </Badge>
                    </td>
                    <td
                      data-label="Follow-up"
                      className={`date-cell ${item.nextFollowUp && item.nextFollowUp < today && !["closed", "dormant"].includes(item.stage) ? "followup-overdue" : ""}`}
                    >
                      {item.nextFollowUp ? (
                        <time dateTime={item.nextFollowUp}>{item.nextFollowUp}</time>
                      ) : (
                        "Not scheduled"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </ScrollRegion>
        ) : (
          <EmptyState
            title="No opportunities match these filters"
            description="Try another stage, owner, follow-up window or search."
            action={
              <Link
                className="button button-secondary"
                href="/crm/pipeline"
                onClick={() => setSearch("")}
              >
                Reset filters
              </Link>
            }
          />
        )}
      </div>
      <div className="directory-footer">
        <output>{visible.length} opportunities shown</output>
        <span>Follow-up dates are maintained by members.</span>
      </div>
    </section>
  );
}
