import { describe, expect, it } from 'vitest';
import { DOJAH_SANDBOX_IDS, DojahVerificationProvider } from './dojah.provider';

const sandbox = new DojahVerificationProvider('app', 'key', 'https://sandbox.dojah.io');
const live = new DojahVerificationProvider('app', 'key', 'https://api.dojah.io');

describe('Dojah shared sandbox numbers', () => {
  it('recognises the published sandbox NIN and BVN on the sandbox host', () => {
    expect(sandbox.isSharedTestId('NIN', DOJAH_SANDBOX_IDS.NIN)).toBe(true);
    expect(sandbox.isSharedTestId('BVN', DOJAH_SANDBOX_IDS.BVN)).toBe(true);
  });
  it('never exempts a number against the live host', () => {
    expect(live.isSharedTestId('NIN', DOJAH_SANDBOX_IDS.NIN)).toBe(false);
  });
  it('does not exempt any other number, or a sandbox number under the other ID type', () => {
    expect(sandbox.isSharedTestId('NIN', '12345678901')).toBe(false);
    expect(sandbox.isSharedTestId('BVN', DOJAH_SANDBOX_IDS.NIN)).toBe(false);
  });
});
