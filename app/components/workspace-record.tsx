import { ArrowLeftIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import type { ReactNode } from "react";
import { SectionTabs } from "./ui";

/** Record layout A: header, tabs with counts, main column and a properties rail. */
export function WorkspaceRecord({
  title,
  description,
  backHref,
  backLabel,
  action,
  badges,
  tabs,
  properties,
  management,
  children,
}: {
  title: string;
  description?: string;
  backHref?: string;
  backLabel?: string;
  action?: ReactNode;
  badges?: ReactNode;
  tabs?: { label: string; href: string; active: boolean; count?: number }[];
  properties: { label: string; value: ReactNode }[];
  management?: ReactNode;
  children: ReactNode;
}) {
  return (
    <main className={`workspace-shell workspace-record${tabs ? " record-page" : ""}`}>
      <div className="workspace-content">
        <div className="page-heading record-heading">
          <div className="page-heading-copy">
            {backHref && backLabel ? (
              <Link className="back-link" href={backHref}>
                <ArrowLeftIcon aria-hidden="true" />
                {backLabel}
              </Link>
            ) : null}
            <h1>{title}</h1>
            {badges ? <div className="record-badges">{badges}</div> : null}
            {description ? <p>{description}</p> : null}
          </div>
          {action}
        </div>
        {tabs ? <SectionTabs label={`${title} sections`} tabs={tabs} /> : null}
        <div className="relationship-layout">
          <div className="relationship-main">{children}</div>
          <aside className="relationship-properties" aria-label="Properties">
            <h2>Properties</h2>
            <dl>
              {properties.map((property) => (
                <div key={property.label}>
                  <dt>{property.label}</dt>
                  <dd>{property.value}</dd>
                </div>
              ))}
            </dl>
            {management ? (
              <section className="record-management" aria-label="Record management">
                <h3>Record management</h3>
                {management}
              </section>
            ) : null}
          </aside>
        </div>
      </div>
    </main>
  );
}
export { RecordSection } from "./record-section";
