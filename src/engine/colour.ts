// A person's colour in each appearance, chosen by contrast so that any colour reads well (WCAG 2.1, at least
// 4.5 to 1 for words). In dark mode the colour is lightened until dark words read on it, the way Rebuild Log
// does it; in light mode it stays as chosen, with white or dark words, whichever reads better.

/** The dark words used on a person's colour, and the dark and light pages it sits on. */
export const INK = "#0f1115";
export const DARK_SURFACE = "#1b1d21";
export const LIGHT_BG = "#f4f4f2";
export const WHITE = "#ffffff";

/** Least contrast for words: WCAG AA for normal text */
export const MIN_CONTRAST = 4.5;
/** Dark mode aims a little higher, to match the softer, lighter colours of Rebuild Log's dark mode */
export const DARK_CONTRAST = 6;

function rgb(hex: string): [number, number, number] {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) throw new Error(`Not a colour: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

const toHex = (c: number[]) => `#${c.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;

/** Relative luminance, 0 (black) to 1 (white) */
export function luminance(hex: string): number {
  const [r, g, b] = rgb(hex).map((v) => {
    const s = v / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Contrast ratio between two colours, 1 to 21 */
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

/** `hex` moved `t` of the way (0 to 1) toward `to` */
export function mix(hex: string, to: string, t: number): string {
  const a = rgb(hex), b = rgb(to);
  return toHex(a.map((v, i) => v + (b[i]! - v) * t));
}

/** `hex` moved toward `to` in 5% steps until `ok` holds. Only called where `to` itself passes (white or near
 * black against the pages here), so one of the steps always does. */
function shiftUntil(hex: string, to: string, ok: (c: string) => boolean): string {
  return Array.from({ length: 21 }, (_, step) => mix(hex, to, step / 20)).find(ok)!;
}

export interface Tones {
  /** Buttons, ticks and other things filled with the person's colour */
  fill: string;
  /** Words on that fill */
  on: string;
  /** The person's colour for words and lines on the page */
  text: string;
}

/** A person's colour for light mode and for dark mode */
export function personTones(hex: string): { light: Tones; dark: Tones } {
  const colour = hex.toLowerCase();
  const light: Tones = {
    fill: colour,
    on: contrast(WHITE, colour) >= contrast(INK, colour) ? WHITE : INK,
    text: shiftUntil(colour, INK, (c) => contrast(c, LIGHT_BG) >= MIN_CONTRAST),
  };
  const lifted = shiftUntil(colour, WHITE, (c) => contrast(c, INK) >= DARK_CONTRAST && contrast(c, DARK_SURFACE) >= MIN_CONTRAST);
  const dark: Tones = { fill: lifted, on: INK, text: lifted };
  return { light, dark };
}
