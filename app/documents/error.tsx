"use client";
import { DataError } from "@/app/components/error-state";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Documents unavailable"
      reset={reset}
      backHref="/"
      backLabel="Back to Overview"
    />
  );
}
