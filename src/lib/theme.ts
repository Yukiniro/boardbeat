import { getCurrentWindow } from "@tauri-apps/api/window";

import { startSurface, syncSurface } from "@/lib/surface";

export type ThemePreference = "system" | "light" | "dark";

const STORAGE_KEY = "boardbeat.theme";
const LEGACY_KEY = "keysound.theme";
const listeners = new Set<() => void>();

export function isThemePreference(value: string): value is ThemePreference {
  return value === "system" || value === "light" || value === "dark";
}

function storedTheme(key: string) {
  try {
    const stored = localStorage.getItem(key);
    return stored && isThemePreference(stored) ? stored : null;
  } catch {
    return null;
  }
}

export function readThemePreference(): ThemePreference {
  return storedTheme(STORAGE_KEY) ?? storedTheme(LEGACY_KEY) ?? "system";
}

function prefersDark() {
  return window.matchMedia("(prefers-color-scheme: dark)").matches;
}

export function applyTheme(preference: ThemePreference = readThemePreference()) {
  const dark = preference === "dark" || (preference === "system" && prefersDark());
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  syncSurface();
  const tauriInternals = "__TAURI_INTERNALS__";
  const internals = (
    window as unknown as Record<string, { metadata?: { currentWindow?: unknown } } | undefined>
  )[tauriInternals];
  if (!internals?.metadata?.currentWindow) return;
  try {
    void getCurrentWindow()
      .setTheme(preference === "system" ? null : preference)
      .catch(() => {});
  } catch {
    return;
  }
}

function notify() {
  for (const listener of listeners) listener();
}

export function setThemePreference(preference: ThemePreference) {
  try {
    localStorage.setItem(STORAGE_KEY, preference);
  } catch {}
  applyTheme(preference);
  notify();
}

export function subscribeThemePreference(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function startTheme() {
  const legacy = storedTheme(STORAGE_KEY) === null && storedTheme(LEGACY_KEY);
  if (legacy) setThemePreference(legacy);
  else applyTheme();
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
    if (readThemePreference() === "system") applyTheme("system");
  });
  // The settings window and the tray are separate webviews on one origin.
  window.addEventListener("storage", (e) => {
    if (e.key !== STORAGE_KEY) return;
    applyTheme();
    notify();
  });
  startSurface();
}
