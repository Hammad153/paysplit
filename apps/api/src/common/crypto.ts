import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';

const GCM_ALGORITHM = 'aes-256-gcm';
const IV_LENGTH_BYTES = 12;

export function sha256(input: string): string {
  return createHash('sha256').update(input).digest('hex');
}

export function randomToken(): string {
  return randomBytes(32).toString('base64url');
}

export function sixDigitCode(): string {
  return String(randomInt(0, 1_000_000)).padStart(6, '0');
}

export function safeEqualHex(leftHex: string, rightHex: string): boolean {
  const leftBuf = Buffer.from(leftHex, 'hex');
  const rightBuf = Buffer.from(rightHex, 'hex');
  return leftBuf.length === rightBuf.length && timingSafeEqual(leftBuf, rightBuf);
}

/** Encrypts short sensitive strings (such as BVN/NIN) using AES-256-GCM as `iv.tag.ciphertext`. */
export function encrypt(plaintext: string, base64Key: string): string {
  const iv = randomBytes(IV_LENGTH_BYTES);
  const key = Buffer.from(base64Key, 'base64');
  const cipher = createCipheriv(GCM_ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv, authTag, ciphertext].map((chunk) => chunk.toString('base64url')).join('.');
}

/** Decrypts a payload produced by `encrypt()`. */
export function decrypt(encodedPayload: string, base64Key: string): string {
  const segments = encodedPayload.split('.').map((part) => Buffer.from(part, 'base64url'));
  const [iv, authTag, ciphertext] = segments;
  if (!iv || !authTag || !ciphertext) {
    throw new Error('Malformed ciphertext');
  }
  const decipher = createDecipheriv(GCM_ALGORITHM, Buffer.from(base64Key, 'base64'), iv);
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
}

/**
 * Generates a keyed HMAC-SHA256 fingerprint for identity numbers so duplicates
 * can be detected across accounts without persisting raw numbers.
 */
export function idFingerprint(idType: string, idNumber: string, base64Key: string): string {
  const key = Buffer.from(base64Key, 'base64');
  return createHmac('sha256', key).update(`${idType}:${idNumber}`).digest('hex');
}
