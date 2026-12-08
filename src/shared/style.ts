import type { CSSProperties } from "react";
import { personTones } from "../engine/colour.ts";

/** Sets a CSS custom property, such as the person's colour (--you), on an element. */
export function cssVar(name: `--${string}`, value: string): CSSProperties {
  return { [name]: value } as CSSProperties;
}

/** A person's colour, worked out for light and for dark, on an element with the "you" class (theme.css picks the
 * set for the appearance in use). */
export function youStyle(hex: string): CSSProperties {
  const { light, dark } = personTones(hex);
  return {
    "--you-light": light.fill, "--on-you-light": light.on, "--you-text-light": light.text,
    "--you-dark": dark.fill, "--on-you-dark": dark.on, "--you-text-dark": dark.text,
  } as CSSProperties;
}
