import { describe, expect, it } from 'vitest';
import { adminAction, maskEmail } from './ensure-admin';

describe('admin account at start-up', () => {
  it('creates the admin when no account has that email', () => {
    expect(adminAction(null, false)).toBe('create');
  });
  it('updates an existing admin so a rotated password takes effect', () => {
    expect(adminAction({ role: 'ADMIN' }, false)).toBe('update');
  });
  it('never promotes a customer account at start-up', () => {
    expect(adminAction({ role: 'USER' }, false)).toBe('refuse');
  });
  it('promotes only when the operator runs the seed script on purpose', () => {
    expect(adminAction({ role: 'USER' }, true)).toBe('update');
  });
  it('masks the email in logs', () => {
    expect(maskEmail('owner@example.com')).toBe('o***@example.com');
  });
});
