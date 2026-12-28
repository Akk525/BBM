"use client";

import { HopDots, PixelBadge } from "@/app/components/blocks";
import { useThemePreference } from "@/app/components/theme-selector";
import { WorkspaceForm } from "@/app/components/workspace-form";
import {
  type ThemePreference,
  getPlayfulSnapshot,
  setPlayful,
  setThemePreference,
  subscribeToTheme,
} from "@/lib/theme";
import { useState, useSyncExternalStore } from "react";
import { renameAction } from "./actions";

/** The badge is drawn from the name, so it redraws as you type. Nothing is saved until you say so. */
export function ProfileForm({ name }: { name: string }) {
  const [draft, setDraft] = useState(name);
  return (
    <div className="settings-profile">
      <PixelBadge name={draft} className="settings-badge" />
      <WorkspaceForm action={renameAction} label="Save name" className="crm-form">
        <label>
          Name
          <input
            name="displayName"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={120}
            autoComplete="name"
            required
          />
        </label>
      </WorkspaceForm>
      <p className="muted">
        Your pixel badge is drawn from your name, so it changes as you type. Everyone in the
        workspace sees both.
      </p>
    </div>
  );
}

const LOOKS: { value: ThemePreference; label: string }[] = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "system", label: "Match device" },
];

export function LookPicker() {
  const preference = useThemePreference();
  const playful = useSyncExternalStore(subscribeToTheme, getPlayfulSnapshot, () => true);
  return (
    <>
      <div className="look-picker" role="radiogroup" aria-label="Theme">
        {LOOKS.map((look) => (
          <label key={look.value} data-look={look.value}>
            <input
              type="radio"
              name="look"
              className="sr-only"
              checked={preference === look.value}
              onChange={() => setThemePreference(look.value)}
            />
            <span className="look-preview" aria-hidden="true">
              <i />
              <i />
            </span>
            {look.label}
          </label>
        ))}
      </div>
      <label className="playful-switch">
        <input
          type="checkbox"
          checked={playful}
          onChange={(event) => setPlayful(event.target.checked)}
        />
        <span>
          <strong>Playful animations</strong>
          <small>
            Dropping blocks and little hops. They stay off if your device asks for less motion.
          </small>
        </span>
        <HopDots />
      </label>
    </>
  );
}

type Action = "logout" | "logout-all";

export function SettingsActions() {
  const [pending, setPending] = useState<Action | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(action: Action) {
    setPending(action);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${action}`, { method: "POST" });
      if (!response.ok) throw new Error("Could not log you out. Try again.");
      window.location.assign("/login");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not log you out. Try again.");
      setPending(null);
    }
  }

  return (
    <div>
      <div className="settings-actions">
        <button
          className="button button-secondary"
          type="button"
          disabled={pending !== null}
          onClick={() => submit("logout")}
        >
          {pending === "logout" ? "Logging out…" : "Log out"}
        </button>
        {confirming ? (
          <span className="settings-confirm">
            Every device, including this one?
            <button
              className="button button-danger"
              type="button"
              disabled={pending !== null}
              onClick={() => submit("logout-all")}
            >
              {pending === "logout-all" ? "Logging out…" : "Yes, log out everywhere"}
            </button>
            <button
              className="button button-secondary"
              type="button"
              disabled={pending !== null}
              onClick={() => setConfirming(false)}
            >
              Cancel
            </button>
          </span>
        ) : (
          <button
            className="button button-danger"
            type="button"
            onClick={() => setConfirming(true)}
          >
            Log out everywhere
          </button>
        )}
      </div>
      {error ? (
        <p className="error-message" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  );
}
