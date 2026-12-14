import { describe, expect, it } from 'vitest';
import { loginSchema, normalisePhone, registerSchema, setPasswordSchema } from './schemas';

describe('normalisePhone', () => {
  it.each([
    ['08031234567', '08031234567'],
    ['0803 123 4567', '08031234567'],
    ['0803-123-4567', '08031234567'],
    ['+2348031234567', '08031234567'],
    ['2348031234567', '08031234567'],
  ])('%s -> %s', (raw, out) => expect(normalisePhone(raw)).toBe(out));
  it.each(['8031234567', '080312345678', '+44 7700 900123', '0803123456a', ''])('rejects %s', (raw) => expect(normalisePhone(raw)).toBeNull());
});

describe('registerSchema', () => {
  it('accepts name and email, with no password (FR-01 via the design)', () => {
    expect(registerSchema.parse({ firstName: 'Ada', lastName: 'Obi', email: ' ADA@Example.com ' }).email).toBe('ada@example.com');
  });
  it('drops a password if one is sent', () => {
    expect(registerSchema.parse({ firstName: 'Ada', lastName: 'Obi', email: 'ada@example.com', password: 'x' })).not.toHaveProperty('password');
  });
  it('rejects a phone number in the email field', () => expect(registerSchema.safeParse({ firstName: 'Ada', lastName: 'Obi', email: '08031234567' }).success).toBe(false));
  it('rejects a short name', () => expect(registerSchema.safeParse({ firstName: 'A', lastName: 'Obi', email: 'ada@example.com' }).success).toBe(false));
});

describe('setPasswordSchema', () => {
  it('accepts a matching password with a letter and a number', () => {
    expect(setPasswordSchema.safeParse({ password: 'abc12345', confirmPassword: 'abc12345' }).success).toBe(true);
  });
  it.each([
    ['too short', 'ab1', 'ab1'],
    ['no number', 'abcdefgh', 'abcdefgh'],
    ['no letter', '12345678', '12345678'],
    ['mismatch', 'abc12345', 'abc12346'],
  ])('rejects %s', (_label, password, confirmPassword) => {
    expect(setPasswordSchema.safeParse({ password, confirmPassword }).success).toBe(false);
  });
});

describe('loginSchema', () => {
  it('remember defaults to false', () => {
    expect(loginSchema.parse({ email: 'a@b.co', password: 'x' }).remember).toBe(false);
    expect(loginSchema.parse({ email: 'a@b.co', password: 'x', remember: true }).remember).toBe(true);
  });
});
