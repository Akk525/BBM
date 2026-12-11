"use client";

import {
  type ThemePreference,
  getThemeSnapshot,
  setThemePreference,
  subscribeToTheme,
} from "@/lib/theme";
import { useSyncExternalStore } from "react";

const getServerSnapshot = (): ThemePreference => "system";

/** Shared between the app toolbar, account settings, and public sign-in pages. */
export function useThemePreference(): ThemePreference {
  return useSyncExternalStore(subscribeToTheme, getThemeSnapshot, getServerSnapshot);
}

export function ThemeSelector() {
  const preference = useThemePreference();
  return (
    <label className="theme-selector" title={`Theme: ${preference}`}>
      <span className="sr-only">Theme</span>
      <select
        aria-label="Theme"
        value={preference}
        onChange={(event) => setThemePreference(event.target.value as ThemePreference)}
      >
        <option value="light">Light</option>
        <option value="dark">Dark</option>
        <option value="system">System</option>
      </select>
    </label>
  );
}
