import { describe, expect, it } from "vitest";
import { contrast, DARK_CONTRAST, DARK_SURFACE, INK, LIGHT_BG, luminance, MIN_CONTRAST, mix, personTones, WHITE } from "../../src/engine/colour.ts";
import { PROFILE_COLOURS } from "../../src/store/profiles.ts";

describe("a person's colour in light and dark", () => {
  it("measures contrast the WCAG way", () => {
    expect(luminance("#000000")).toBe(0);
    expect(luminance("#ffffff")).toBe(1);
    expect(contrast("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrast("#ffffff", "#000000")).toBeCloseTo(21, 5);
    expect(contrast("#777777", "#777777")).toBe(1);
    expect(mix("#000000", "#ffffff", 0.5)).toBe("#808080");
    expect(() => luminance("blue")).toThrow("Not a colour: blue");
  });

  it("every colour on offer reads well, as a fill with words on it and as words on the page", () => {
    for (const { hex } of PROFILE_COLOURS) {
      const { light, dark } = personTones(hex);
      expect(light.fill).toBe(hex);
      expect(contrast(light.fill, light.on)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      expect(contrast(light.text, LIGHT_BG)).toBeGreaterThanOrEqual(MIN_CONTRAST);
      // Dark mode: dark words on a lighter shade, as in Rebuild Log
      expect(dark.on).toBe(INK);
      expect(contrast(dark.fill, INK)).toBeGreaterThanOrEqual(DARK_CONTRAST);
      expect(contrast(dark.text, DARK_SURFACE)).toBeGreaterThanOrEqual(MIN_CONTRAST);
    }
  });

  it("white words where they read better, dark where they do", () => {
    expect(personTones("#2563EB").light.on).toBe(WHITE);
    expect(personTones("#ea580c").light.on).toBe(INK);
    // A pale colour is darkened for words on the page, and needs no lightening in dark mode
    const pale = personTones("#fde047");
    expect(pale.light.text).not.toBe("#fde047");
    expect(pale.dark.fill).toBe("#fde047");
    // Black is lifted to a grey that dark words read on
    const black = personTones("#000000").dark.fill;
    expect(black).not.toBe("#000000");
    expect(contrast(black, INK)).toBeGreaterThanOrEqual(DARK_CONTRAST);
  });
});
