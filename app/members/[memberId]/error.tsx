"use client";
import { DataError } from "@/app/components/error-state";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Member profile unavailable"
      reset={reset}
      backHref="/members"
      backLabel="Back to Members"
    />
  );
}
