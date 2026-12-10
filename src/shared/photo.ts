// A person's picture: the square they framed, shrunk so it's small enough to keep with the person, sync and
// back up (about 20KB).
import { centred, type Frame } from "../engine/frame.ts";

const SIZE = 256;

/** Reads a picture file, the right way up. */
export const loadPhoto = (file: Blob) => createImageBitmap(file, { imageOrientation: "from-image" });

/** The framed square of a picture, as a small image to keep. */
export function framePhoto(image: ImageBitmap, f: Frame): string {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, f.x, f.y, f.side, f.side, 0, 0, SIZE, SIZE);
  const webp = canvas.toDataURL("image/webp", 0.82);
  // Browsers without WebP encoding give back a PNG; a JPEG is much smaller
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}

/** A picture cropped to a square from the middle. */
export async function shrinkPhoto(file: Blob): Promise<string> {
  const image = await loadPhoto(file);
  try { return framePhoto(image, centred(image.width, image.height)); } finally { image.close(); }
}
