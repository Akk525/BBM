import {
  ArrowRightIcon,
  BackpackIcon,
  CalendarIcon,
  ChatBubbleIcon,
  CheckCircledIcon,
  CubeIcon,
  FileTextIcon,
  MagnifyingGlassIcon,
  PersonIcon,
  ReaderIcon,
} from "@radix-ui/react-icons";
import Link from "next/link";
import type { ReactNode } from "react";
export function PageHeader({
  title,
  description,
  action,
}: { title: string; description: string; action?: ReactNode }) {
  return (
    <div className="page-heading" data-page-title={title}>
      <div className="page-heading-copy">
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {action}
    </div>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "accent" | "success" | "warning" | "danger" | "info";
}) {
  const value =
    typeof children === "string" ? children.trim().toLowerCase().replaceAll("_", " ") : "";
  const states: Record<string, string> = {
    active: "success",
    done: "success",
    completed: "success",
    approved: "success",
    "in progress": "accent",
    "in review": "warning",
    paused: "warning",
    overdue: "danger",
    high: "danger",
    medium: "warning",
    low: "info",
    "to do": "neutral",
    todo: "neutral",
    administrator: "accent",
    leadership: "info",
    lead: "accent",
    contributor: "info",
    pitching: "accent",
    negotiating: "warning",
    meeting: "info",
    prospect: "info",
    guide: "success",
    spec: "info",
    deck: "accent",
    proposal: "warning",
  };
  const resolved = tone === "neutral" ? (states[value] ?? "neutral") : tone;
  return (
    <span
      className={`badge badge-${resolved}`}
      data-tone={resolved}
      data-state={
        [
          "active",
          "done",
          "completed",
          "approved",
          "in progress",
          "in review",
          "paused",
          "overdue",
          "to do",
          "todo",
          "pitching",
          "negotiating",
          "meeting",
          "prospect",
        ].includes(value) || undefined
      }
    >
      {children}
    </span>
  );
}
export function Avatar({ name }: { name: string }) {
  const color =
    [...name.toLowerCase()].reduce((sum, char) => sum + (char.codePointAt(0) ?? 0), 0) % 5;
  return (
    <span className="avatar" data-color={color} aria-hidden="true">
      {name
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join("") || "?"}
    </span>
  );
}
export function EmptyState({
  title,
  description,
  action,
  subject,
}: { title: string; description: string; action?: ReactNode; subject?: string }) {
  const context = (subject ?? title).toLowerCase();
  const Icon = /matching|found/.test(title.toLowerCase())
    ? MagnifyingGlassIcon
    : /project/.test(context)
      ? BackpackIcon
      : /task|approval|action/.test(context)
        ? CheckCircledIcon
        : /team|vertical|member/.test(context)
          ? PersonIcon
          : /document/.test(context)
            ? FileTextIcon
            : /meeting|decision/.test(context)
              ? ChatBubbleIcon
              : /event|calendar/.test(context)
                ? CalendarIcon
                : /relationship|organization|follow-up/.test(context)
                  ? ReaderIcon
                  : CubeIcon;
  return (
    <div className="empty-state">
      <span className="empty-icon">
        <Icon aria-hidden="true" />
      </span>
      <h2>{title}</h2>
      <p>{description}</p>
      {action}
    </div>
  );
}

/** Dates stay explicit; semantic color supplements the readable urgency label. */
export function DueDate({ value, complete = false }: { value: string | null; complete?: boolean }) {
  if (!value) return <span className="muted">Not scheduled</span>;
  const today = new Date().toISOString().slice(0, 10);
  const overdue = !complete && value < today;
  const dueToday = !complete && value === today;
  return (
    <span className={`due-date${overdue ? " is-overdue" : dueToday ? " is-due-today" : ""}`}>
      <time dateTime={value}>
        {new Date(`${value}T00:00:00Z`).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })}
      </time>
      {overdue ? <small>Overdue</small> : dueToday ? <small>Today</small> : null}
    </span>
  );
}
export function Stat({ label, value, hint }: { label: string; value: number; hint: string }) {
  return (
    <div className="stat" aria-label={`${label}: ${value}`}>
      <dt>{label}</dt>
      <dd>
        {value}
        <small className="sr-only">{hint}</small>
      </dd>
    </div>
  );
}
export function ReportLink() {
  return (
    <Link className="button button-secondary" href="/admin/access/report">
      View membership report <ArrowRightIcon aria-hidden="true" />
    </Link>
  );
}
export function TableSkeleton() {
  return (
    <div className="workspace-content" aria-busy="true" aria-label="Loading records">
      <div className="skeleton skeleton-title" />
      <div className="skeleton skeleton-subtitle" />
      <div className="skeleton skeleton-toolbar" />
      <div className="table-skeleton">
        {[1, 2, 3, 4, 5].map((row) => (
          <div className="skeleton skeleton-row" key={row} />
        ))}
      </div>
      <output className="sr-only">Loading records…</output>
    </div>
  );
}

export function ScrollRegion({ label, children }: { label: string; children: ReactNode }) {
  return (
    // biome-ignore lint/a11y/noNoninteractiveTabindex: Keyboard users need to scroll overflowing tables.
    <section className="table-scroll" aria-label={label} tabIndex={0}>
      {children}
    </section>
  );
}

export function SectionTabs({
  label,
  tabs,
}: {
  label: string;
  tabs: { label: string; href: string; active: boolean; count?: number }[];
}) {
  return (
    <nav className="section-tabs" aria-label={label}>
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.active ? "page" : undefined}>
          {tab.label}
          {tab.count !== undefined ? <span className="tab-count">{tab.count}</span> : null}
        </Link>
      ))}
    </nav>
  );
}

export function DirectorySearch({
  value,
  onChange,
  label,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  label: string;
  placeholder: string;
}) {
  return (
    <label className="directory-search">
      <MagnifyingGlassIcon aria-hidden="true" />
      <span className="sr-only">{label}</span>
      <input
        type="search"
        value={value}
        placeholder={placeholder}
        onChange={(event) => onChange(event.target.value)}
      />
    </label>
  );
}

export function DirectorySort({
  descending,
  onChange,
  label,
}: { descending: boolean; onChange: (descending: boolean) => void; label: string }) {
  return (
    <label className="mobile-directory-sort">
      <span className="sr-only">{label}</span>
      <select
        aria-label={label}
        value={descending ? "descending" : "ascending"}
        onChange={(event) => onChange(event.target.value === "descending")}
      >
        <option value="ascending">Name: A–Z</option>
        <option value="descending">Name: Z–A</option>
      </select>
    </label>
  );
}
