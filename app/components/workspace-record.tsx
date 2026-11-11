import { ArrowLeftIcon } from "@radix-ui/react-icons";
import Link from "next/link";
import type { ReactNode } from "react";
export function WorkspaceRecord({
  title,
  description,
  backHref,
  backLabel,
  action,
  properties,
  children,
}: {
  title: string;
  description?: string;
  backHref: string;
  backLabel: string;
  action?: ReactNode;
  properties: { label: string; value: ReactNode }[];
  children: ReactNode;
}) {
  return (
    <main className="workspace-shell workspace-record">
      <div className="workspace-content">
        <Link className="back-link" href={backHref}>
          <ArrowLeftIcon aria-hidden="true" />
          {backLabel}
        </Link>
        <div className="page-heading">
          <div>
            <h1>{title}</h1>
            {description ? <p>{description}</p> : null}
          </div>
          {action}
        </div>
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
          </aside>
        </div>
      </div>
    </main>
  );
}
export function RecordSection({
  title,
  action,
  children,
}: { title: string; action?: ReactNode; children: ReactNode }) {
  return (
    <section className="relationship-section">
      <div className="relationship-section-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
