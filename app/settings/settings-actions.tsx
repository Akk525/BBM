"use client";

import { useState } from "react";

type Action = "logout" | "logout-all";

export function SettingsActions() {
  const [pending, setPending] = useState<Action | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: Action) {
    setPending(action);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${action}`, { method: "POST" });
      if (!response.ok) throw new Error("The session could not be updated.");
      window.location.assign("/login");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The session could not be updated.");
      setPending(null);
    }
  }

  return (
    <div>
      <div className="settings-actions">
        <button
          className="secondary-button"
          type="button"
          disabled={pending !== null}
          onClick={() => submit("logout")}
        >
          {pending === "logout" ? "Logging out" : "Log out"}
        </button>
        <button
          className="danger-button"
          type="button"
          disabled={pending !== null}
          onClick={() => submit("logout-all")}
        >
          {pending === "logout-all" ? "Revoking sessions" : "Log out everywhere"}
        </button>
      </div>
      {error ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
