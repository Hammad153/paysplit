import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import type { Env } from '../config/env';
import { JobsService } from './jobs.service';

describe('JobsService when Redis is unreachable', () => {
  it('rejects enqueue quickly instead of hanging the request that triggered it', async () => {
    const jobs = new JobsService({ APP_ENV: 'local', RUN_JOBS: false, REDIS_URL: 'redis://127.0.0.1:1' } as unknown as Env);
    const started = Date.now();
    await expect(jobs.enqueue('anything', {})).rejects.toThrow();
    expect(Date.now() - started).toBeLessThan(8_000);
    await jobs.onModuleDestroy();
  }, 20_000);

  it('reports unhealthy rather than throwing', async () => {
    const jobs = new JobsService({ APP_ENV: 'local', RUN_JOBS: false, REDIS_URL: 'redis://127.0.0.1:1' } as unknown as Env);
    expect(await jobs.health()).toBe(false);
    await jobs.onModuleDestroy();
  }, 20_000);
});
