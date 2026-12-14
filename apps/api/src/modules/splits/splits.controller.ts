import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, Req } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import { listQuerySchema, ruleSchema } from '@paysplit/contracts';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import { requireIdempotencyKey } from '../../core/idempotency';
import type { User } from '../../entities';
import { AuthedRequest, CurrentUser, Public, SkipCsrf } from '../auth/decorators';
import { EventsService } from './events.service';
import { RulesService } from './rules.service';
import { SplitService } from './split.service';

const uuidParamPipe = new ParseUUIDPipe({ version: '4' });

@ApiTags('rules & splits')
@Controller()
export class SplitsController {
  constructor(
    private readonly rulesService: RulesService,
    private readonly splitService: SplitService,
  ) {}

  @Get('rules')
  list(@CurrentUser() currentUser: User) {
    return this.rulesService.list(currentUser.id);
  }

  @Post('rules')
  create(@CurrentUser() currentUser: User, @Body(new ZodPipe(ruleSchema)) payload: z.infer<typeof ruleSchema>) {
    return this.rulesService.create(currentUser, payload);
  }

  @Patch('rules/:id')
  update(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) ruleId: string,
    @Body(new ZodPipe(ruleSchema)) payload: z.infer<typeof ruleSchema>,
  ) {
    return this.rulesService.update(currentUser, ruleId, payload);
  }

  /** Every time this rule was considered in a split run, newest first. Survives deletion of the rule. */
  @Get('rules/:id/executions')
  executions(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) ruleId: string,
    @Query(new ZodPipe(listQuerySchema)) query: z.infer<typeof listQuerySchema>,
  ) {
    return this.rulesService.executions(currentUser.id, ruleId, query.page, query.pageSize);
  }

  @HttpCode(200)
  @Post('rules/:id/activate')
  activate(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) ruleId: string) {
    return this.rulesService.setStatus(currentUser, ruleId, 'ACTIVE');
  }

  @HttpCode(200)
  @Post('rules/:id/pause')
  pause(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) ruleId: string) {
    return this.rulesService.setStatus(currentUser, ruleId, 'PAUSED');
  }

  @HttpCode(204)
  @Delete('rules/:id')
  async remove(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) ruleId: string) {
    await this.rulesService.remove(currentUser, ruleId);
  }

  @Get('splits/preview')
  preview(@CurrentUser() currentUser: User) {
    return this.splitService.preview(currentUser);
  }

  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @HttpCode(200)
  @Post('splits/run-now')
  runNow(@CurrentUser() currentUser: User, @Headers('idempotency-key') idempotencyKey: string | undefined) {
    return this.splitService.runNow(currentUser, requireIdempotencyKey(idempotencyKey));
  }

  @Get('splits/runs')
  runs(
    @CurrentUser() currentUser: User,
    @Query(new ZodPipe(listQuerySchema)) query: z.infer<typeof listQuerySchema>,
  ) {
    return this.splitService.listRuns(currentUser.id, query.page, query.pageSize);
  }

  @Get('splits/runs/:id')
  run(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) runId: string) {
    return this.splitService.getRun(currentUser.id, runId);
  }
}

@ApiTags('webhooks')
@Controller('webhooks')
export class WebhooksController {
  constructor(private readonly eventsService: EventsService) {}

  @Public()
  @SkipCsrf()
  @SkipThrottle()
  @HttpCode(200)
  @Post('payments/:provider')
  async payments(@Param('provider') providerName: string, @Req() request: AuthedRequest) {
    await this.eventsService.ingest(providerName, request.rawBody, request.headers);
    return { ok: true };
  }
}
