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

describe('registerSchema (FR-01: the form collects the password)', () => {
  const ok = { firstName: 'Ada', lastName: 'Obi', email: ' ADA@Example.com ', password: 'Passw0rd!', confirmPassword: 'Passw0rd!' };
  it('accepts a complete form and normalises the email', () => {
    expect(registerSchema.parse(ok).email).toBe('ada@example.com');
  });
  it('requires a password that meets the rules', () => {
    expect(registerSchema.safeParse({ ...ok, password: undefined, confirmPassword: undefined }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, password: 'short1', confirmPassword: 'short1' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...ok, password: 'onlyletters', confirmPassword: 'onlyletters' }).success).toBe(false);
  });
  it('rejects a confirmation that does not match, on the confirm field', () => {
    const r = registerSchema.safeParse({ ...ok, confirmPassword: 'Different1' });
    expect(r.success).toBe(false);
    expect(!r.success && r.error.issues[0]?.path).toEqual(['confirmPassword']);
  });
  it('rejects a phone number in the email field', () => expect(registerSchema.safeParse({ ...ok, email: '08031234567' }).success).toBe(false));
  it('rejects a short name', () => expect(registerSchema.safeParse({ ...ok, firstName: 'A' }).success).toBe(false));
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
