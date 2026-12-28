"use client";
import { DataError } from "./components/error-state";
import "./globals.css";
import "./workspace-design.css";
import "./workspace-structure.css";
import "./workspace-look.css";

/** Last-resort recovery when even the authenticated layout cannot load. */
export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <html lang="en">
      <body>
        <DataError
          title="Workspace unavailable"
          reset={reset}
          backHref="/login"
          backLabel="Back to sign in"
        />
      </body>
    </html>
  );
}
