import { describe, expect, it, vi } from 'vitest';
import { AuthService, describeAgent } from './auth.service';

/** Device list and sign-out-a-device: scoped to the caller, never leaks token hashes, unknown ids are 404. */
function setup(rows: Record<string, unknown>[] = [], affected = 1) {
  const repo = { find: vi.fn().mockResolvedValue(rows), update: vi.fn().mockResolvedValue({ affected }) };
  const qb = { update: vi.fn(), set: vi.fn(), where: vi.fn(), andWhere: vi.fn(), execute: vi.fn().mockResolvedValue({ affected }) };
  for (const k of ['update', 'set', 'where', 'andWhere'] as const) qb[k].mockReturnValue(qb);
  const manager = { getRepository: () => repo, createQueryBuilder: () => qb };
  const audit = { log: vi.fn() };
  const svc = new AuthService({ manager } as never, {} as never, audit as never, {} as never);
  return { svc, repo, qb, audit };
}

describe('describeAgent', () => {
  it('names browser and system in plain words', () => {
    expect(describeAgent('Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36')).toBe('Chrome on Android');
    expect(describeAgent('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605 Version/18.0 Mobile Safari/604.1')).toBe('Safari on iPhone');
    expect(describeAgent('Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows');
  });
  it('handles a missing or unknown agent', () => {
    expect(describeAgent(null)).toBe('Unknown device');
    expect(describeAgent('curl/8.0')).toBe('Browser on Unknown system');
  });
});

describe('listSessions', () => {
  it('queries only the caller live sessions and marks the current one', async () => {
    const { svc, repo } = setup([
      { id: 's1', userAgent: 'curl/8.0', createdAt: new Date('2026-12-01'), tokenHash: 'secret-hash' },
      { id: 's2', userAgent: null, createdAt: new Date('2026-12-02'), tokenHash: 'other-hash' },
    ]);
    const out = await svc.listSessions('u1', 's2');
    expect(repo.find.mock.calls[0]![0].where.userId).toBe('u1');
    expect(out.map((d) => d.current)).toEqual([false, true]);
    expect(JSON.stringify(out)).not.toContain('hash');
  });
  it('returns an empty list when nothing is signed in', async () => {
    expect(await setup([]).svc.listSessions('u1')).toEqual([]);
  });
});

describe('revokeSession', () => {
  it('only revokes a session belonging to the caller and audits it', async () => {
    const { svc, repo, audit } = setup();
    await svc.revokeSession('u1', 's9');
    expect(repo.update.mock.calls[0]![0]).toMatchObject({ id: 's9', userId: 'u1' });
    expect(audit.log).toHaveBeenCalledWith(expect.objectContaining({ action: 'auth.session_revoked', entityId: 's9' }));
  });
  it("answers 404 for another user's or an already signed-out session", async () => {
    const { svc, audit } = setup([], 0);
    await expect(svc.revokeSession('u1', 'someone-elses')).rejects.toMatchObject({ status: 404 });
    expect(audit.log).not.toHaveBeenCalled();
  });
});

describe('revokeOtherSessions', () => {
  it('keeps the current device signed in', async () => {
    const { svc, qb } = setup([], 3);
    expect(await svc.revokeOtherSessions('u1', 'keep')).toEqual({ signedOut: 3 });
    expect(qb.where.mock.calls[0]![1]).toEqual({ userId: 'u1' });
    expect(qb.andWhere).toHaveBeenCalledWith('id <> :keepSessionId', { keepSessionId: 'keep' });
  });
});
