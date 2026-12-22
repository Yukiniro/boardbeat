import { invoke } from "@tauri-apps/api/core";

/** A card that gets its own clipped material, in CSS pixels of this webview. */
export type SurfaceCard = { x: number; y: number; width: number; height: number; radius: number };

const reduced = window.matchMedia(
  "(prefers-reduced-transparency: reduce), (prefers-contrast: more)",
);
let measure: (() => SurfaceCard[]) | null = null;
let latest = 0;

function inTauri() {
  return "__TAURI_INTERNALS__" in window;
}

/**
 * Asks for the system material behind this window. The page stays opaque
 * until the material is in place, and turns opaque before it is removed.
 */
export function syncSurface() {
  if (!inTauri()) return;
  const root = document.documentElement;
  if (reduced.matches) delete root.dataset.surface;
  const call = ++latest;
  void invoke<boolean>("set_window_surface", {
    dark: root.classList.contains("dark"),
    reduced: reduced.matches,
    cards: measure?.() ?? [],
  })
    .catch(() => false)
    .then((frost) => {
      if (call !== latest) return;
      if (frost) root.dataset.surface = "frost";
      else delete root.dataset.surface;
    });
}

/** Clips the material to these cards instead of filling the whole window. */
export function setSurfaceCards(cards: (() => SurfaceCard[]) | null) {
  measure = cards;
  syncSurface();
}

export function cardsOf(selector: string): SurfaceCard[] {
  return [...document.querySelectorAll<HTMLElement>(selector)].map((card) => {
    const { x, y, width, height } = card.getBoundingClientRect();
    return { x, y, width, height, radius: parseFloat(getComputedStyle(card).borderTopLeftRadius) };
  });
}

export function startSurface() {
  reduced.addEventListener("change", syncSurface);
  // macOS reports its accessibility display settings only to native code.
  window.addEventListener("focus", syncSurface);
}
