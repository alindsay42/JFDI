import { describe, expect, it } from "vitest";
import { centred, clamp, pan, zoomOf, zoomTo } from "../../src/engine/frame.ts";

describe("framing a picture", () => {
  it("starts with the biggest square from the middle", () => {
    expect(centred(400, 300)).toEqual({ x: 50, y: 0, side: 300 });
    expect(centred(300, 500)).toEqual({ x: 0, y: 100, side: 300 });
  });

  it("stays inside the photo, and between a 32nd and all of it", () => {
    expect(clamp({ x: -10, y: 400, side: 100 }, 400, 300)).toEqual({ x: 0, y: 200, side: 100 });
    expect(clamp({ x: 0, y: 0, side: 1 }, 320, 640).side).toBe(10);
    expect(clamp({ x: 50, y: 50, side: 900 }, 400, 300)).toEqual({ x: 50, y: 0, side: 300 });
  });

  it("moves with the finger, at the view's scale", () => {
    // A 200px view of a 100px square: dragging 40px right moves the square 20px left
    expect(pan({ x: 100, y: 100, side: 100 }, 40, -20, 200, 400, 400)).toEqual({ x: 80, y: 110, side: 100 });
    expect(pan({ x: 0, y: 0, side: 300 }, 50, 0, 300, 400, 300)).toEqual({ x: 0, y: 0, side: 300 });
  });

  it("zooms about the middle of the frame", () => {
    const f = zoomTo({ x: 50, y: 0, side: 300 }, 2, 400, 300);
    expect(f).toEqual({ x: 125, y: 75, side: 150 });
    expect(zoomOf(f, 400, 300)).toBe(2);
    expect(zoomTo(f, 0.5, 400, 300)).toEqual({ x: 50, y: 0, side: 300 });
  });
});
