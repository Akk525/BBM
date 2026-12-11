"use client";
import { DataError } from "@/app/components/error-state";
export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <DataError
      title="Access review unavailable"
      reset={reset}
      backHref="/admin/access"
      backLabel="Back to Administration"
    />
  );
}
