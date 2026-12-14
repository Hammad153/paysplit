import { describe, expect, it } from 'vitest';
import { AVATAR_MAX_BYTES, decodeAvatar } from './avatar';

const jpeg = (size: number) => {
  const b = Buffer.alloc(size, 0x11);
  b[0] = 0xff; b[1] = 0xd8; b[2] = 0xff;
  b[size - 2] = 0xff; b[size - 1] = 0xd9;
  return b;
};

describe('decodeAvatar', () => {
  it('accepts a well-formed JPEG thumbnail', () => {
    const out = decodeAvatar(jpeg(500).toString('base64'));
    expect(out?.length).toBe(500);
  });
  it('rejects missing or empty input', () => {
    expect(decodeAvatar(undefined)).toBeNull();
    expect(decodeAvatar('')).toBeNull();
  });
  it('rejects bytes that are not a JPEG (e.g. PNG or HTML)', () => {
    expect(decodeAvatar(Buffer.from('<html>' + 'x'.repeat(200)).toString('base64'))).toBeNull();
    const png = jpeg(500); png[0] = 0x89; png[1] = 0x50;
    expect(decodeAvatar(png.toString('base64'))).toBeNull();
  });
  it('rejects a JPEG without its end marker (truncated upload)', () => {
    const cut = jpeg(500).subarray(0, 400);
    expect(decodeAvatar(cut.toString('base64'))).toBeNull();
  });
  it('enforces the size bounds', () => {
    expect(decodeAvatar(jpeg(50).toString('base64'))).toBeNull();
    expect(decodeAvatar(jpeg(AVATAR_MAX_BYTES).toString('base64'))?.length).toBe(AVATAR_MAX_BYTES);
    expect(decodeAvatar(jpeg(AVATAR_MAX_BYTES + 1).toString('base64'))).toBeNull();
  });
});
