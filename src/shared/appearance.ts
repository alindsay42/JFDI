// Light or dark: match the device (the default), or always one or the other. A setting for this device,
// kept in the browser rather than the database, so it applies before anything else loads.
export type Appearance = "auto" | "light" | "dark";

const KEY = "jfdi-appearance";

export function getAppearance(): Appearance {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "auto";
  } catch {
    return "auto";
  }
}

/** Puts an appearance on the page, and the browser's own bar into the same colour. */
export function applyAppearance(a: Appearance): void {
  const root = document.documentElement;
  if (a === "auto") delete root.dataset.theme;
  else root.dataset.theme = a;
  const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
  if (bg) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", bg);
}

export function setAppearance(a: Appearance): void {
  try {
    if (a === "auto") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, a);
  } catch {
    // Private browsing: it still applies until the app closes
  }
  applyAppearance(a);
}

/** Applies the saved appearance, and keeps the browser's bar right when the device changes, on "auto". */
export function startAppearance(): void {
  applyAppearance(getAppearance());
  window.matchMedia?.("(prefers-color-scheme: dark)").addEventListener?.("change", () => applyAppearance(getAppearance()));
}
