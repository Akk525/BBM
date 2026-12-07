"use client";
import { DataError } from "@/app/components/error-state";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Position history unavailable"
      reset={reset}
      backHref="/members/positions"
      backLabel="Back to Positions"
    />
  );
}
