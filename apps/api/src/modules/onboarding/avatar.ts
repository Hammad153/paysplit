export const AVATAR_MAX_BYTES = 60_000;
const MIN_AVATAR_BYTES = 100;

/**
 * Validates a base64-encoded JPEG avatar thumbnail (SOI `FF D8 FF` .. EOI `FF D9`).
 * Returns null for invalid or oversized inputs so avatar issues never block KYC.
 */
export function decodeAvatar(base64Payload: string | undefined): Buffer | null {
  if (!base64Payload) {
    return null;
  }

  const imageBytes = Buffer.from(base64Payload, 'base64');
  if (imageBytes.length < MIN_AVATAR_BYTES || imageBytes.length > AVATAR_MAX_BYTES) {
    return null;
  }

  const hasJpegHeader = imageBytes[0] === 0xff && imageBytes[1] === 0xd8 && imageBytes[2] === 0xff;
  const hasJpegFooter =
    imageBytes[imageBytes.length - 2] === 0xff && imageBytes[imageBytes.length - 1] === 0xd9;

  return hasJpegHeader && hasJpegFooter ? imageBytes : null;
}
