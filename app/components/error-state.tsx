"use client";
import { PageHeader } from "./ui";
export function DataError({
  title,
  reset,
  backHref,
  backLabel,
}: { title: string; reset: () => void; backHref: string; backLabel: string }) {
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader title={title} description="The page could not be loaded." />
        <div className="error-state">
          <h2>Something interrupted the connection</h2>
          <p role="alert">
            We could not load this data. Check your connection or try again when the database is
            available.
          </p>
          <div className="dialog-actions">
            <a className="button button-secondary" href={backHref}>
              {backLabel}
            </a>
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                reset();
                window.location.reload();
              }}
            >
              Try again
            </button>
          </div>
        </div>
      </div>
    </main>
  );
}
