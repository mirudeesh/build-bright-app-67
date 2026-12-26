export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
]);

export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

function matchesMagicBytes(bytes: Uint8Array, mime: string): boolean {
  if (bytes.length < 12) return false;
  if (mime === "image/png") {
    return (
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    );
  }
  if (mime === "image/jpeg") {
    return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  }
  if (mime === "image/gif") {
    return (
      bytes[0] === 0x47 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x38 &&
      (bytes[4] === 0x37 || bytes[4] === 0x39) &&
      bytes[5] === 0x61
    );
  }
  if (mime === "image/webp") {
    return (
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50
    );
  }
  return false;
}

export async function validateImageFile(
  file: File
): Promise<{ ok: boolean; reason?: string }> {
  if (file.size <= 0) {
    return { ok: false, reason: "Selected file is empty." };
  }
  if (file.size > MAX_IMAGE_BYTES) {
    return { ok: false, reason: "Image must be less than 5 MB." };
  }
  const mime = file.type.toLowerCase();
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mime)) {
    return { ok: false, reason: "Only PNG, JPEG, WebP, or GIF images are allowed." };
  }
  try {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
    if (!matchesMagicBytes(header, mime)) {
      return { ok: false, reason: "File contents do not match the declared image format." };
    }
  } catch {
    return { ok: false, reason: "Unable to verify image file." };
  }
  return { ok: true };
}
