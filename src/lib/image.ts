// Client-side: shrink phone screenshots before upload. Keeps requests under
// Vercel's 4.5 MB body limit and cuts Claude image tokens (cost) a lot.

export interface ResizedImage {
  media_type: "image/jpeg";
  data: string; // base64 without prefix
  preview: string; // data URL for <img>
}

export async function resizeImage(file: File, maxSide = 1568, quality = 0.82): Promise<ResizedImage> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
  const w = Math.round(bitmap.width * scale);
  const h = Math.round(bitmap.height * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas not supported");
  ctx.drawImage(bitmap, 0, 0, w, h);
  bitmap.close();
  const dataUrl = canvas.toDataURL("image/jpeg", quality);
  return { media_type: "image/jpeg", data: dataUrl.split(",")[1], preview: dataUrl };
}
