// A person's picture: cropped to a square from the middle and shrunk, so it's small enough to keep with the
// person, sync and back up (about 20KB).
const SIZE = 256;

export async function shrinkPhoto(file: Blob): Promise<string> {
  const image = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(image.width, image.height);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, (image.width - side) / 2, (image.height - side) / 2, side, side, 0, 0, SIZE, SIZE);
  image.close();
  const webp = canvas.toDataURL("image/webp", 0.82);
  // Browsers without WebP encoding give back a PNG; a JPEG is much smaller
  return webp.startsWith("data:image/webp") ? webp : canvas.toDataURL("image/jpeg", 0.85);
}
