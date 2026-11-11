"use client";
import { DataError } from "@/app/components/error-state";
export default function CrmError({ reset }: { error: Error; reset: () => void }) {
  return <DataError title="CRM unavailable" reset={reset} backHref="/" backLabel="Back to home" />;
}
