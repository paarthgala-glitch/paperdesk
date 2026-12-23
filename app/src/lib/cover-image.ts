// A cover chosen from a file: made small and kept inside the item itself, so it works offline and is in backups.
const LONG_SIDE = 720;
const MAX_FILE = 25_000_000;

/** The size a picture is saved at: at most 720px on its longer side, never enlarged. */
export function coverSize(width: number, height: number): { width: number; height: number } {
  const k = Math.min(1, LONG_SIDE / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * k)), height: Math.max(1, Math.round(height * k)) };
}

/** Reads a JPEG, PNG or WebP file and returns it as a small JPEG data address. */
export async function coverFromFile(file: File): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Choose a JPEG, PNG or WebP picture.");
  if (file.size > MAX_FILE) throw new Error("That picture is over 25 MB. Choose a smaller one.");
  let picture: ImageBitmap;
  try { picture = await createImageBitmap(file); } catch { throw new Error("That picture couldn’t be opened. Try another one."); }
  const { width, height } = coverSize(picture.width, picture.height);
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("This browser couldn’t prepare the picture.");
  ctx.fillStyle = "#ffffff"; // behind see-through PNGs, which JPEG would turn black
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(picture, 0, 0, width, height);
  picture.close();
  return canvas.toDataURL("image/jpeg", 0.85);
}
