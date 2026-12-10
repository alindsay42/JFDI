// Framing a picture: which square of the photo is kept. Sizes are in the photo's own pixels.

export interface Frame {
  /** Left and top of the square */
  x: number;
  y: number;
  /** Its side */
  side: number;
}

/** The biggest square, from the middle: what's kept unless it's moved. */
export function centred(width: number, height: number): Frame {
  const side = Math.min(width, height);
  return { x: (width - side) / 2, y: (height - side) / 2, side };
}

/** Keeps a frame inside the photo, and no smaller than a 32nd of it, nor bigger than fits. */
export function clamp(f: Frame, width: number, height: number): Frame {
  const most = Math.min(width, height);
  const side = Math.min(most, Math.max(most / 32, f.side));
  return {
    x: Math.min(width - side, Math.max(0, f.x)),
    y: Math.min(height - side, Math.max(0, f.y)),
    side,
  };
}

/** Moves the frame so the picture appears to move by (dx, dy) on a view `view` pixels wide. */
export function pan(f: Frame, dx: number, dy: number, view: number, width: number, height: number): Frame {
  const scale = f.side / view;
  return clamp({ ...f, x: f.x - dx * scale, y: f.y - dy * scale }, width, height);
}

/** Zooms to `zoom` times the biggest square (1 = all of it), keeping the middle of the frame where it is. */
export function zoomTo(f: Frame, zoom: number, width: number, height: number): Frame {
  const side = Math.min(width, height) / Math.max(1, zoom);
  const cx = f.x + f.side / 2, cy = f.y + f.side / 2;
  return clamp({ x: cx - side / 2, y: cy - side / 2, side }, width, height);
}

/** How far in a frame is zoomed: 1 for the biggest square. */
export const zoomOf = (f: Frame, width: number, height: number) => Math.min(width, height) / f.side;
