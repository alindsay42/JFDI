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
  paintFrame();
}

// The colour of the browser's bar along the top (and, in the installed app on Android, the bar along the
// bottom): the person's colour on their screens, otherwise the page's own background.
let frame: string | null = null;

function paintFrame(): void {
  const colour = frame ?? getComputedStyle(document.documentElement).getPropertyValue("--bg").trim();
  if (colour) document.querySelector('meta[name="theme-color"]')?.setAttribute("content", colour);
}

/** Frames the screen in a person's colour, or (null) in the page's own background. */
export function setFrame(colour: string | null): void {
  frame = colour;
  paintFrame();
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
