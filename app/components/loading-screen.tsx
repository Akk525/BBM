"use client";
import { useEffect, useState } from "react";
import { HopDots } from "./blocks";

const SLOW_AFTER_MS = 8000;

/**
 * Keeps the page's shape while it loads. The stylesheet hides it for the first moment, so pages that
 * open at once never flash it.
 */
export function LoadingScreen({ rows = 6 }: { rows?: number }) {
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setSlow(true), SLOW_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <div className="workspace-content loading-screen" aria-busy="true" aria-label="Loading records">
      <div className="page-heading">
        <p className="loading-word">
          <HopDots /> Loading
        </p>
      </div>
      <div className="skeleton skeleton-toolbar" />
      <div className="table-skeleton">
        {Array.from({ length: rows }, (_, index) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: Placeholder rows have no identity.
          <div className="skeleton-line" key={index}>
            <span className="skeleton" />
            <span className="skeleton" />
            <span className="skeleton" />
          </div>
        ))}
      </div>
      <output className={slow ? "slow-notice" : "sr-only"}>
        {slow ? (
          <>
            <span>This is taking longer than usual. You can keep waiting.</span>
            <button
              type="button"
              className="button button-secondary"
              onClick={() => window.location.reload()}
            >
              Try again
            </button>
          </>
        ) : (
          "Loading records…"
        )}
      </output>
    </div>
  );
}
