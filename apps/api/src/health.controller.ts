import { Controller, Get, HttpException } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { DataSource } from 'typeorm';
import { JobsService } from './core/jobs.service';
import { Public } from './modules/auth/decorators';

@ApiTags('ops')
@SkipThrottle()
@Controller()
export class HealthController {
  constructor(
    private readonly ds: DataSource,
    private readonly jobs: JobsService,
  ) {}

  /** Liveness: the process is up. */
  @Public() @Get('health') health() {
    return { ok: true };
  }

  /** Readiness: database and queue reachable. */
  @Public() @Get('ready') async ready() {
    const db = await this.ds.query('SELECT 1').then(() => true, () => false);
    const redis = await this.jobs.health();
    if (!db || !redis) throw new HttpException({ code: 'NOT_READY', message: 'Dependencies unavailable', db, redis }, 503);
    return { ok: true, db, redis };
  }
}
