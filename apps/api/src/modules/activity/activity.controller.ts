import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { listQuerySchema, transactionQuerySchema } from '@paysplit/contracts';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodPipe } from '../../common/zod.pipe';
import type { User } from '../../entities';
import { CurrentUser } from '../auth/decorators';
import { ActivityService } from './activity.service';

const uuidParamPipe = new ParseUUIDPipe({ version: '4' });
const notificationQuerySchema = listQuerySchema.extend({
  filter: z.enum(['all', 'unread', 'read']).default('all'),
});
const statementQuerySchema = transactionQuerySchema.extend({
  format: z.enum(['csv', 'pdf']).default('csv'),
});
const markReadBodySchema = z.object({
  ids: z.union([z.array(z.string().uuid()).max(100), z.literal('all')]),
});

@ApiTags('activity')
@Controller()
export class ActivityController {
  constructor(private readonly activityService: ActivityService) {}

  @Get('dashboard')
  dashboard(@CurrentUser() currentUser: User) {
    return this.activityService.dashboard(currentUser);
  }

  @Get('transactions')
  list(
    @CurrentUser() currentUser: User,
    @Query(new ZodPipe(transactionQuerySchema)) query: z.infer<typeof transactionQuerySchema>,
  ) {
    return this.activityService.list(currentUser.id, query);
  }

  @Get('transactions/:id')
  get(@CurrentUser() currentUser: User, @Param('id', uuidParamPipe) transactionId: string) {
    return this.activityService.get(currentUser.id, transactionId);
  }

  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Get('transactions/:id/receipt.pdf')
  async receipt(
    @CurrentUser() currentUser: User,
    @Param('id', uuidParamPipe) transactionId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const pdfBuffer = await this.activityService.receiptPdf(currentUser, transactionId);
    response.set({
      'Content-Type': 'application/pdf',
      'Content-Disposition': `attachment; filename="paysplit-receipt-${transactionId.slice(0, 8)}.pdf"`,
    });
    return new StreamableFile(pdfBuffer);
  }

  @Get('statements/summary')
  summary(@CurrentUser() currentUser: User, @Query(new ZodPipe(transactionQuerySchema)) query: z.infer<typeof transactionQuerySchema>) {
    const { page: _p, pageSize: _s, ...filters } = query;
    return this.activityService.statementTotals(currentUser.id, filters);
  }

  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @Get('statements')
  async statement(
    @CurrentUser() currentUser: User,
    @Query(new ZodPipe(statementQuerySchema)) query: z.infer<typeof statementQuerySchema>,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { format, page: _ignoredPage, pageSize: _ignoredSize, ...filters } = query;
    const dateStamp = new Date().toISOString().slice(0, 10);

    if (format === 'pdf') {
      response.set({
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="paysplit-statement-${dateStamp}.pdf"`,
      });
      return new StreamableFile(await this.activityService.statementPdf(currentUser, filters));
    }

    response.set({
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="paysplit-statement-${dateStamp}.csv"`,
    });
    const csvContent = await this.activityService.statementCsv(currentUser.id, filters);
    return new StreamableFile(Buffer.from(`\uFEFF${csvContent}`));
  }

  @Get('notifications')
  notifications(
    @CurrentUser() currentUser: User,
    @Query(new ZodPipe(notificationQuerySchema)) query: z.infer<typeof notificationQuerySchema>,
  ) {
    return this.activityService.notifications(currentUser.id, query.filter, query.page, query.pageSize);
  }

  @HttpCode(200)
  @Post('notifications/read')
  async read(
    @CurrentUser() currentUser: User,
    @Body(new ZodPipe(markReadBodySchema)) payload: z.infer<typeof markReadBodySchema>,
  ) {
    await this.activityService.markRead(currentUser.id, payload.ids);
    return { ok: true };
  }

  @Throttle({ default: { limit: 3, ttl: 60_000 } })
  @Get('me/export')
  async export(@CurrentUser() currentUser: User, @Res({ passthrough: true }) response: Response) {
    response.set({ 'Content-Disposition': 'attachment; filename="paysplit-my-data.json"' });
    return this.activityService.exportData(currentUser);
  }
}
