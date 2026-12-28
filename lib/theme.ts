/** Presentation preference only; this never carries identity or authorization state. */
export type ThemePreference = "light" | "dark" | "system";
export const THEME_STORAGE_KEY = "boilerblockchain-theme";
const LEGACY_THEME_STORAGE_KEY = "bum-theme";
const THEME_EVENT = "boilerblockchain:theme-change";
export const MOTION_STORAGE_KEY = "boilerblockchain-motion";

export function parseThemePreference(value: unknown): ThemePreference {
  return value === "light" || value === "dark" ? value : "system";
}

/** Runs before hydration. System mode deliberately leaves resolution to CSS. */
export const THEME_INIT_SCRIPT = `(() => {
  let preference = 'system';
  try {
    const stored = localStorage.getItem('${THEME_STORAGE_KEY}') ?? localStorage.getItem('${LEGACY_THEME_STORAGE_KEY}');
    if (stored === 'light' || stored === 'dark') preference = stored;
  } catch {}
  const root = document.documentElement;
  try {
    if (localStorage.getItem('${MOTION_STORAGE_KEY}') === 'calm') root.dataset.motion = 'calm';
  } catch {}
  root.dataset.themePreference = preference;
  if (preference === 'system') delete root.dataset.theme;
  else root.dataset.theme = preference;
})();`;

function applyThemePreference(preference: ThemePreference) {
  document.documentElement.dataset.themePreference = preference;
  if (preference === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = preference;
}

export function setThemePreference(preference: ThemePreference) {
  applyThemePreference(preference);
  try {
    localStorage.setItem(THEME_STORAGE_KEY, preference);
  } catch {
    // The preference still works for this visit when browser storage is disabled.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}

/** "Playful animations" for this device. The device's own reduced-motion setting always wins. */
export function setPlayful(playful: boolean) {
  if (playful) delete document.documentElement.dataset.motion;
  else document.documentElement.dataset.motion = "calm";
  try {
    if (playful) localStorage.removeItem(MOTION_STORAGE_KEY);
    else localStorage.setItem(MOTION_STORAGE_KEY, "calm");
  } catch {
    // The choice still works for this visit when browser storage is disabled.
  }
  window.dispatchEvent(new Event(THEME_EVENT));
}
export function getPlayfulSnapshot(): boolean {
  return document.documentElement.dataset.motion !== "calm";
}

export function getThemeSnapshot(): ThemePreference {
  return parseThemePreference(document.documentElement.dataset.themePreference);
}

export function subscribeToTheme(callback: () => void) {
  const onStorage = (event: StorageEvent) => {
    if (
      event.key !== null &&
      event.key !== THEME_STORAGE_KEY &&
      event.key !== LEGACY_THEME_STORAGE_KEY
    )
      return;
    let preference: ThemePreference = "system";
    try {
      preference = parseThemePreference(
        localStorage.getItem(THEME_STORAGE_KEY) ?? localStorage.getItem(LEGACY_THEME_STORAGE_KEY),
      );
    } catch {
      // Fall back to system when storage is no longer available.
    }
    applyThemePreference(preference);
    callback();
  };
  window.addEventListener(THEME_EVENT, callback);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(THEME_EVENT, callback);
    window.removeEventListener("storage", onStorage);
  };
}
