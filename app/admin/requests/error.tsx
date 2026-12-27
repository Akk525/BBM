"use client";
import { DataError } from "@/app/components/error-state";
export default function AccessRequestsError({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Access requests unavailable"
      reset={reset}
      backHref="/"
      backLabel="Back to home"
    />
  );
}
