import { describe, expect, it, vi } from 'vitest';
import { AdminService } from './admin.service';

/** Board filters on the admin lists: "Unverified" and payment search, both inside the admin's scope. */
const admin = { id: 'a1' } as never;

function qbFake(result: unknown) {
  const qb: Record<string, ReturnType<typeof vi.fn>> = {};
  for (const k of ['where', 'andWhere', 'orderBy', 'skip', 'take', 'select']) qb[k] = vi.fn(() => qb);
  qb.getManyAndCount = vi.fn().mockResolvedValue(result);
  qb.getRawMany = vi.fn().mockResolvedValue(result);
  return qb;
}

describe('admin users filter', () => {
  const run = async (kycStatus?: string) => {
    const qb = qbFake([[], 0]);
    const manager = { getRepository: () => ({ createQueryBuilder: () => qb }) };
    const svc = new AdminService({ manager } as never, {} as never, {} as never, {} as never);
    await svc.users(admin, { page: 1, pageSize: 10, kycStatus });
    return { and: qb.andWhere!.mock.calls.map((c) => c[0] as string), where: qb.where!.mock.calls.map((c) => c[0] as string) };
  };
  it('Unverified means anyone not yet approved', async () => {
    expect((await run('NOT_APPROVED')).and).toContain("u.kyc_status <> 'APPROVED'");
  });
  it('an exact status still filters exactly', async () => {
    expect((await run('APPROVED')).and).toContain('u.kyc_status = :k');
  });
  it('lists customer accounts only, never admins', async () => {
    expect((await run()).where).toContain("u.role = 'USER'");
  });
});

describe('admin salary payments search', () => {
  it('narrows payments to users matching the search, within scope', async () => {
    const scoped = qbFake([{ id: 'u1' }, { id: 'u2' }]);
    const hits = qbFake([{ id: 'u2' }]);
    const payments = qbFake([[], 0]);
    const qbs = [scoped, hits, payments];
    const find = vi.fn().mockResolvedValue([]);
    const manager = { getRepository: () => ({ createQueryBuilder: () => qbs.shift(), find }) };
    const svc = new AdminService({ manager } as never, {} as never, {} as never, {} as never);
    await svc.salaryPayments(admin, { page: 1, pageSize: 10, search: 'funke' });
    expect(hits.where!).toHaveBeenCalledWith('u.id IN (:...ids)', { ids: ['u1', 'u2'] });
    expect(payments.where!).toHaveBeenCalledWith('p.user_id IN (:...ids)', { ids: ['u2'] });
  });

  it('adds date and split-status conditions only when asked', async () => {
    const run = async (extra: object) => {
      const scoped = qbFake([{ id: 'u1' }]);
      const payments = qbFake([[], 0]);
      const qbs = [scoped, payments];
      const manager = { getRepository: () => ({ createQueryBuilder: () => qbs.shift(), find: vi.fn().mockResolvedValue([]) }) };
      await new AdminService({ manager } as never, {} as never, {} as never, {} as never).salaryPayments(admin, { page: 1, pageSize: 10, ...extra });
      return payments.andWhere!.mock.calls.map((c) => c[0] as string);
    };
    expect(await run({})).toEqual([]);
    const filtered = await run({ from: '2026-01-01', to: '2026-01-31', status: 'NOT_SPLIT' });
    expect(filtered).toHaveLength(3);
    expect(filtered.join(' ')).toMatch(/NOT EXISTS/);
  });
});
