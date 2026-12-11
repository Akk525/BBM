"use client";
import { DataError } from "@/app/components/error-state";
export default function TeamAccessError({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Team access unavailable"
      reset={reset}
      backHref="/"
      backLabel="Back to home"
    />
  );
}
