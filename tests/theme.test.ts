import { runInNewContext } from "node:vm";
import { ThemeSelector } from "@/app/components/theme-selector";
import {
  MOTION_STORAGE_KEY,
  THEME_INIT_SCRIPT,
  THEME_STORAGE_KEY,
  getThemeSnapshot,
  setThemePreference,
  subscribeToTheme,
} from "@/lib/theme";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";

function browser(initial: Record<string, string> = {}) {
  const stored = new Map(Object.entries(initial));
  const dataset: Record<string, string> = { theme: "dark" };
  const storage = {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  };
  return { stored, dataset, storage, document: { documentElement: { dataset } } };
}
afterEach(() => vi.unstubAllGlobals());

describe("workspace appearance preference", () => {
  it.each(["light", "dark"])("applies saved %s before React hydration", (preference) => {
    const state = browser({ [THEME_STORAGE_KEY]: preference });
    runInNewContext(THEME_INIT_SCRIPT, { document: state.document, localStorage: state.storage });
    expect(state.dataset).toEqual({ theme: preference, themePreference: preference });
  });

  it.each([undefined, "system", "invalid"])(
    "lets CSS follow the device for preference %s, removing a stale explicit theme",
    (preference) => {
      const state = browser(preference ? { [THEME_STORAGE_KEY]: preference } : {});
      runInNewContext(THEME_INIT_SCRIPT, { document: state.document, localStorage: state.storage });
      expect(state.dataset).toEqual({ themePreference: "system" });
    },
  );

  it("preserves an existing Stage 2 preference until the member selects a new one", () => {
    const state = browser({ "bum-theme": "dark" });
    runInNewContext(THEME_INIT_SCRIPT, { document: state.document, localStorage: state.storage });
    expect(state.dataset.theme).toBe("dark");
    state.storage.setItem(THEME_STORAGE_KEY, "system");
    runInNewContext(THEME_INIT_SCRIPT, { document: state.document, localStorage: state.storage });
    expect(state.dataset).toEqual({ themePreference: "system" });
  });

  it("turns playful animations off before paint only when this device asked for that", () => {
    for (const [saved, motion] of [
      ["calm", "calm"],
      ["anything", undefined],
    ] as const) {
      const state = browser({ [MOTION_STORAGE_KEY]: saved });
      runInNewContext(THEME_INIT_SCRIPT, { document: state.document, localStorage: state.storage });
      expect(state.dataset.motion).toBe(motion);
    }
  });

  it("still initializes system appearance if storage is unavailable", () => {
    const state = browser();
    runInNewContext(THEME_INIT_SCRIPT, {
      document: state.document,
      localStorage: {
        getItem: () => {
          throw new Error("Storage disabled");
        },
      },
    });
    expect(state.dataset).toEqual({ themePreference: "system" });
  });

  it("persists selection, notifies both selectors, and cleans up subscriptions", () => {
    const state = browser();
    vi.stubGlobal("document", state.document);
    vi.stubGlobal("localStorage", state.storage);
    vi.stubGlobal("window", new EventTarget());
    const toolbar = vi.fn();
    const settings = vi.fn();
    const stopToolbar = subscribeToTheme(toolbar);
    const stopSettings = subscribeToTheme(settings);
    setThemePreference("light");
    expect(getThemeSnapshot()).toBe("light");
    expect(state.stored.get(THEME_STORAGE_KEY)).toBe("light");
    expect(toolbar).toHaveBeenCalledOnce();
    expect(settings).toHaveBeenCalledOnce();
    stopToolbar();
    setThemePreference("system");
    expect(state.dataset.theme).toBeUndefined();
    expect(toolbar).toHaveBeenCalledOnce();
    expect(settings).toHaveBeenCalledTimes(2);
    stopSettings();
  });

  it("syncs cross-tab changes and ignores unrelated storage events", () => {
    const state = browser({ [THEME_STORAGE_KEY]: "dark" });
    vi.stubGlobal("document", state.document);
    vi.stubGlobal("localStorage", state.storage);
    const target = new EventTarget();
    vi.stubGlobal("window", target);
    const changed = vi.fn();
    const stop = subscribeToTheme(changed);
    target.dispatchEvent(Object.assign(new Event("storage"), { key: "unrelated" }));
    expect(changed).not.toHaveBeenCalled();
    target.dispatchEvent(Object.assign(new Event("storage"), { key: THEME_STORAGE_KEY }));
    expect(getThemeSnapshot()).toBe("dark");
    expect(changed).toHaveBeenCalledOnce();
    stop();
  });

  it("keeps visit-only selection functional when persistence fails", () => {
    const state = browser();
    vi.stubGlobal("document", state.document);
    vi.stubGlobal("window", new EventTarget());
    vi.stubGlobal("localStorage", {
      setItem: () => {
        throw new Error("Storage disabled");
      },
    });
    expect(() => setThemePreference("dark")).not.toThrow();
    expect(getThemeSnapshot()).toBe("dark");
  });

  it("server-renders a named native selector with all three choices", () => {
    const html = renderToStaticMarkup(createElement(ThemeSelector));
    expect(html).toContain('aria-label="Theme"');
    expect(html).toContain('value="light"');
    expect(html).toContain('value="dark"');
    expect(html).toContain('value="system" selected=""');
  });
});
