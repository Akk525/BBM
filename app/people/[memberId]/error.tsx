"use client";
import { DataError } from "@/app/components/error-state";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Person profile unavailable"
      reset={reset}
      backHref="/people"
      backLabel="Back to Members"
    />
  );
}
