import { PageHeader } from "@/app/components/ui";
import Link from "next/link";

export default function NotFound() {
  return (
    <main className="workspace-shell">
      <div className="workspace-content">
        <PageHeader
          title="Page not found"
          description="This page doesn't exist or you don't have access to it."
          action={
            <Link className="button button-secondary" href="/">
              Go to Home
            </Link>
          }
        />
        <div className="error-state">
          <div className="fallen-blocks" aria-hidden="true" />
          <h2>There is no block here</h2>
          <p>The link may be old, or the record may be private to another group.</p>
        </div>
      </div>
    </main>
  );
}
