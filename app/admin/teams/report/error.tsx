"use client";
import { DataError } from "@/app/components/error-state";
export default function TeamReportError({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Vertical membership report unavailable"
      reset={reset}
      backHref="/admin/teams"
      backLabel="Back to team access"
    />
  );
}
