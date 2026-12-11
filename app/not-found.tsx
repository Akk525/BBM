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
      </div>
    </main>
  );
}
